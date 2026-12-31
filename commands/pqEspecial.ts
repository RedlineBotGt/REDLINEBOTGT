import {
    SlashCommandBuilder, ChatInputCommandInteraction, Client, GuildMember,
    TextChannel, ChannelType, Attachment, EmbedBuilder, ActionRowBuilder,
    ButtonBuilder, ButtonStyle, UserSelectMenuBuilder, ModalBuilder,
    TextInputBuilder, TextInputStyle, MessageFlags, Interaction, FileUploadBuilder, LabelBuilder
} from 'discord.js';
import { getEventsCollection } from '../dashadmin/eventos/eventosstorage';

const KIND = 'pq_especial_unico';
const ROLE_GATE = '1577775671923707944';
const ROLE_KEEP = '1588003745315168276';
const ROLE_TEMP = '1555232579467218984';
const ROLE_MENTION = '1477811279270772848';
const MAX = 30;
const ADMIN_ROLES = ['admin', 'staff'];
let workerStarted = false;
let cycleRunning = false;

export const data = new SlashCommandBuilder()
    .setName('pq')
    .setDescription('Crear el evento especial de participación única')
    .addChannelOption(o => o.setName('publicacion').setDescription('Canal donde se publicará el evento').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addChannelOption(o => o.setName('avisos').setDescription('Canal donde se enviarán los avisos').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addStringOption(o => o.setName('texto').setDescription('Texto completo del evento').setMaxLength(4000).setRequired(true))
    .addStringOption(o => o.setName('dia').setDescription('Fecha de inicio (AAAA-MM-DD)').setRequired(true))
    .addStringOption(o => o.setName('hora').setDescription('Hora de inicio en España (HH:MM)').setRequired(true))
    .addAttachmentOption(o => o.setName('foto').setDescription('Foto desde tu galería').setRequired(false));

function isAdmin(member: GuildMember | null): boolean {
    if (!member) return false;
    return member.roles.cache.some(r => ADMIN_ROLES.includes(r.name.toLowerCase()));
}

function madridDate(date: string, time: string): Date | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    const naive = Date.UTC(y, m - 1, d, hh, mm);
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(naive));
    const get = (k: string) => Number(parts.find(p => p.type === k)?.value);
    const represented = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
    const offset = represented - naive;
    const result = new Date(naive - offset);
    const check = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(result);
    if (!check.includes(date) || !check.includes(time)) return null;
    return result;
}

function formatDate(date: Date): string {
    return new Intl.DateTimeFormat('es-ES', {
        timeZone: 'Europe/Madrid', dateStyle: 'full', timeStyle: 'short'
    }).format(date);
}

function getMentionPayload(_text: string): { content: string; allowedMentions: { users: string[]; roles: string[] } } {
    // Únicamente se notifica al rol @miembro; ninguna mención escrita en el texto genera avisos.
    return {
        content: `<@&${ROLE_MENTION}>`,
        allowedMentions: { users: [], roles: [ROLE_MENTION] }
    };
}

function buildEmbed(ev: any): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setColor(0x00A86B)
        .setTitle('🏁 EVENTO')
        .setDescription(String(ev.text || '').slice(0, 4096))
        .addFields(
            { name: '📅 Inicio', value: formatDate(new Date(ev.startAt)), inline: false },
            { name: '👥 Participantes', value: `${(ev.participants || []).length}/${MAX}\n${(ev.participants || []).length ? ev.participants.map((id: string) => `<@${id}>`).join('\n') : 'Aún no hay participantes'}`, inline: false },
            { name: '🔒 Acceso', value: `Requiere <@&${ROLE_GATE}>`, inline: true }
        )
        .setFooter({ text: ev.closed ? 'Evento cancelado' : 'Inscripciones abiertas' });
    if (ev.image) embed.setImage(ev.image);
    return embed;
}

function buildRows(ev: any, disabled = false) {
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('pqsp:yes').setLabel('Asistiré').setEmoji('✅').setStyle(ButtonStyle.Success).setDisabled(disabled || ev.closed || (ev.participants || []).length >= MAX),
        new ButtonBuilder().setCustomId('pqsp:no').setLabel('No participo').setEmoji('❌').setStyle(ButtonStyle.Danger).setDisabled(disabled || ev.closed),
        new ButtonBuilder().setCustomId('pqsp:admin').setLabel('Gestión admin').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
    );
    return [row];
}

async function currentEvent(guildId: string): Promise<any> {
    const col = await getEventsCollection();
    return col.findOne({ kind: KIND, guildId }, { sort: { createdAt: -1 } });
}

async function saveAndRefresh(client: Client, ev: any): Promise<void> {
    const col = await getEventsCollection();
    await col.updateOne({ _id: ev._id, kind: KIND }, { $set: {
        text: ev.text, image: ev.image || null, startAt: ev.startAt,
        publishChannelId: ev.publishChannelId, noticeChannelId: ev.noticeChannelId,
        participants: ev.participants, reminderSent: ev.reminderSent,
        closed: ev.closed, updatedAt: new Date()
    }});
    const channel = await client.channels.fetch(ev.publishChannelId).catch(() => null) as TextChannel | null;
    if (!channel?.isTextBased() || !('messages' in channel)) return;
    let message = ev.messageId ? await channel.messages.fetch(ev.messageId).catch(() => null) : null;
    if (!message) {
        const mentions = getMentionPayload(ev.text);
        message = await channel.send({ content: mentions.content || undefined, embeds: [buildEmbed(ev)], components: buildRows(ev, ev.closed), allowedMentions: mentions.allowedMentions });
        ev.messageId = message.id;
        await col.updateOne({ _id: ev._id }, { $set: { messageId: message.id } });
    } else {
        const mentions = getMentionPayload(ev.text);
        await message.edit({ content: mentions.content || null, embeds: [buildEmbed(ev)], components: buildRows(ev, ev.closed), allowedMentions: mentions.allowedMentions });
    }
}

async function memberWithRoles(guild: any, userId: string, add: boolean): Promise<void> {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return;
    if (add) {
        await member.roles.add([ROLE_KEEP, ROLE_TEMP]);
    } else {
        await member.roles.remove([ROLE_KEEP, ROLE_TEMP]);
    }
}

async function closeEvent(client: Client, ev: any): Promise<void> {
    const col = await getEventsCollection();
    const claimed = await col.findOneAndUpdate(
        { _id: ev._id, kind: KIND, closed: { $ne: true } },
        { $set: { closed: true, closedAt: new Date(), status: 'cancelled' } },
        { returnDocument: 'after' }
    );
    const closed: any = (claimed as any)?.value ?? claimed;
    if (!closed) return;
    const guild = await client.guilds.fetch(ev.guildId).catch(() => null);
    if (guild) {
        for (const userId of (ev.participants || [])) {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (member?.roles.cache.has(ROLE_TEMP)) await member.roles.remove(ROLE_TEMP).catch(() => {});
        }
    }
    const channel = await client.channels.fetch(ev.publishChannelId).catch(() => null) as TextChannel | null;
    if (channel?.isTextBased() && 'messages' in channel && ev.messageId) {
        const msg = await channel.messages.fetch(ev.messageId).catch(() => null);
        if (msg) await msg.edit({ embeds: [buildEmbed({ ...ev, closed: true })], components: buildRows(ev, true) }).catch(() => {});
    }
    const notice = await client.channels.fetch(ev.noticeChannelId).catch(() => null);
    if (notice?.isTextBased() && 'send' in notice) await notice.send('🔒 El evento especial ha finalizado y se ha retirado el rol temporal a sus participantes.').catch(() => {});
}

async function processWorker(client: Client): Promise<void> {
    if (cycleRunning) return;
    cycleRunning = true;
    try {
        const col = await getEventsCollection();
        const now = new Date();
        const events = await col.find({ kind: KIND, closed: { $ne: true } }).toArray();
        for (const ev of events) {
            const start = new Date(ev.startAt);
            const reminderAt = new Date(start.getTime() - 30 * 60 * 1000);
            if (!ev.reminderSent && now >= reminderAt && now < new Date(start.getTime() + 2 * 60 * 60 * 1000)) {
                const claim = await col.findOneAndUpdate(
                    { _id: ev._id, kind: KIND, reminderSent: { $ne: true }, closed: { $ne: true } },
                    { $set: { reminderSent: true, reminderSentAt: new Date() } },
                    { returnDocument: 'after' }
                );
                if ((claim as any)?.value || claim) {
                    const ch = await client.channels.fetch(ev.publishChannelId).catch(() => null);
                    if (ch?.isTextBased() && 'send' in ch) {
                        await ch.send({
                            content: `⏰ <@&${ROLE_TEMP}> **¡El evento especial comienza en 30 minutos!**`,
                            allowedMentions: { roles: [ROLE_TEMP] }
                        }).catch(async error => {
                            console.error('[PQ ESPECIAL] No se pudo enviar el recordatorio:', error);
                            await col.updateOne({ _id: ev._id }, { $set: { reminderSent: false } });
                        });
                    }
                }
            }
            if (now >= new Date(start.getTime() + 2 * 60 * 60 * 1000)) {
                await closeEvent(client, ev);
            }
        }
    } catch (error) {
        console.error('[PQ ESPECIAL] Error del worker:', error);
    } finally {
        cycleRunning = false;
    }
}

export function startPQEspecialWorker(client: Client): void {
    if (workerStarted) return;
    workerStarted = true;
    console.log('🏁 [PQ ESPECIAL] Worker activo (30 segundos).');
    void processWorker(client);
    setInterval(() => { void processWorker(client); }, 30_000);
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild) {
        await interaction.reply({ content: 'Este comando solo funciona dentro de un servidor.', flags: [MessageFlags.Ephemeral] });
        return;
    }
    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!isAdmin(member)) {
        await interaction.reply({ content: '❌ Solo @admin o @staff pueden crear este evento.', flags: [MessageFlags.Ephemeral] });
        return;
    }
    const existing = await currentEvent(interaction.guildId!);
    if (existing && !existing.closed) {
        await interaction.reply({ content: '⚠️ Ya existe un evento especial activo. Usa Gestión admin para editarlo.', flags: [MessageFlags.Ephemeral] });
        return;
    }
    const publish = interaction.options.getChannel('publicacion', true) as TextChannel;
    const notice = interaction.options.getChannel('avisos', true) as TextChannel;
    const text = interaction.options.getString('texto', true);
    const day = interaction.options.getString('dia', true);
    const time = interaction.options.getString('hora', true);
    const photo = interaction.options.getAttachment('foto') as Attachment | null;
    const startAt = madridDate(day, time);
    if (!startAt || startAt.getTime() <= Date.now()) {
        await interaction.reply({ content: '❌ Fecha u hora no válida. Usa AAAA-MM-DD y HH:MM (hora peninsular española) y una fecha futura.', flags: [MessageFlags.Ephemeral] });
        return;
    }
    if (photo && !(photo.contentType || '').startsWith('image/')) {
        await interaction.reply({ content: '❌ El archivo adjunto debe ser una imagen.', flags: [MessageFlags.Ephemeral] });
        return;
    }
    await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
    const col = await getEventsCollection();
    const ev: any = {
        kind: KIND, guildId: interaction.guildId, text, image: photo?.url || null,
        startAt, publishChannelId: publish.id, noticeChannelId: notice.id,
        participants: [], reminderSent: false, closed: false,
        createdAt: new Date(), createdBy: interaction.user.id
    };
    const result = await col.insertOne(ev);
    ev._id = result.insertedId;
    const mentions = getMentionPayload(ev.text);
    const msg = await publish.send({ content: mentions.content, embeds: [buildEmbed(ev)], components: buildRows(ev), allowedMentions: mentions.allowedMentions });
    ev.messageId = msg.id;
    await col.updateOne({ _id: ev._id }, { $set: { messageId: msg.id } });
    await interaction.editReply({ content: `✅ Evento especial publicado en <#${publish.id}>. Inicio: **${formatDate(startAt)}**. Capacidad: **30 participantes**.` });
}

async function showAdminPanel(interaction: any, ev: any): Promise<void> {
    const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('pqsp:admin:add').setLabel('Añadir participantes').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('pqsp:admin:remove').setLabel('Quitar participantes').setStyle(ButtonStyle.Danger)
    );
    const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('pqsp:admin:edit').setLabel('Editar evento completo').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('pqsp:admin:photo').setLabel('Cambiar foto').setStyle(ButtonStyle.Secondary)
    );
    const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('pqsp:admin:cancel').setLabel('Cancelar evento').setEmoji('🛑').setStyle(ButtonStyle.Danger)
    );
    await interaction.reply({
        content: `**Gestión del evento**\nParticipantes: **${ev.participants.length}/${MAX}**\nInicio: **${formatDate(new Date(ev.startAt))}**\n\nElige una acción:`,
        components: [row1, row2, row3],
        flags: [MessageFlags.Ephemeral]
    });
}
export async function handlePQEspecialInteraction(interaction: Interaction, client: Client): Promise<boolean> {
    if (!interaction.isButton() && !interaction.isUserSelectMenu() && !interaction.isModalSubmit()) return false;
    if (!interaction.customId.startsWith('pqsp:')) return false;
    if (!interaction.guild) {
        await interaction.reply({ content: 'Esta acción solo está disponible dentro del servidor.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    const ev = await currentEvent(interaction.guildId!);
    if (!ev) {
        await interaction.reply({ content: 'El evento especial ya no está activo.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    if (ev.closed) {
        await interaction.reply({ content: '🔒 El evento especial ya ha finalizado.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    if (interaction.customId === 'pqsp:yes' || interaction.customId === 'pqsp:no') {
        if (!member?.roles.cache.has(ROLE_GATE)) {
            await interaction.reply({ content: `❌ Necesitas el rol <@&${ROLE_GATE}> para participar.`, flags: [MessageFlags.Ephemeral] });
            return true;
        }
        const participants: string[] = ev.participants || [];
        if (interaction.customId === 'pqsp:yes') {
            if (participants.includes(interaction.user.id)) {
                await interaction.reply({ content: 'Ya estás inscrito.', flags: [MessageFlags.Ephemeral] });
                return true;
            }
            if (participants.length >= MAX) {
                await interaction.reply({ content: '❌ Se han completado las 30 plazas.', flags: [MessageFlags.Ephemeral] });
                return true;
            }
            participants.push(interaction.user.id);
            await memberWithRoles(interaction.guild, interaction.user.id, true);
        } else {
            if (!participants.includes(interaction.user.id)) {
                await interaction.reply({ content: 'No figuras entre los participantes.', flags: [MessageFlags.Ephemeral] });
                return true;
            }
            ev.participants = participants.filter(id => id !== interaction.user.id);
            await memberWithRoles(interaction.guild, interaction.user.id, false);
        }
        if (interaction.customId === 'pqsp:yes') ev.participants = participants;
        await saveAndRefresh(client, ev);
        if (interaction.customId === 'pqsp:yes') {
            const noticeChannel = await client.channels.fetch(ev.noticeChannelId).catch(() => null);
            if (noticeChannel?.isTextBased() && 'send' in noticeChannel) {
                await noticeChannel.send({
                    content: `✅ <@${interaction.user.id}> ha confirmado su asistencia al evento.`,
                    allowedMentions: { users: [interaction.user.id], roles: [], parse: [] }
                }).catch(error => console.error('[PQ ESPECIAL] No se pudo avisar de la inscripción:', error));
            }
        }
        await interaction.reply({ content: interaction.customId === 'pqsp:yes' ? '✅ Inscripción confirmada.' : '✅ Has cancelado tu participación.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    if (!isAdmin(member)) {
        await interaction.reply({ content: '❌ Solo @admin o @staff pueden gestionar este evento.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    if (interaction.customId === 'pqsp:admin') {
        await showAdminPanel(interaction, ev);
        return true;
    }
    if (interaction.customId === 'pqsp:admin:cancel') {
        await closeEvent(client, ev);
        await interaction.reply({ content: '🔒 Evento cancelado. Se han desactivado los botones y retirado el rol temporal a los participantes.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    if (interaction.customId === 'pqsp:admin:add' || interaction.customId === 'pqsp:admin:remove') {
        const menu = new UserSelectMenuBuilder()
            .setCustomId(interaction.customId === 'pqsp:admin:add' ? 'pqsp:select:add' : 'pqsp:select:remove')
            .setPlaceholder('Selecciona uno o varios participantes')
            .setMinValues(1).setMaxValues(10);
        await interaction.reply({ content: 'Selecciona los usuarios:', components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu)], flags: [MessageFlags.Ephemeral] });
        return true;
    }
    if (interaction.isUserSelectMenu() && (interaction.customId === 'pqsp:select:add' || interaction.customId === 'pqsp:select:remove')) {
        const add = interaction.customId === 'pqsp:select:add';
        let ids: string[] = ev.participants || [];
        let changed = 0;
        for (const id of interaction.values) {
            if (add) {
                if (ids.includes(id) || ids.length >= MAX) continue;
                ids.push(id);
                await memberWithRoles(interaction.guild, id, true);
            } else {
                if (!ids.includes(id)) continue;
                ids = ids.filter(x => x !== id);
                await memberWithRoles(interaction.guild, id, false);
            }
            changed++;
        }
        ev.participants = ids;
        await saveAndRefresh(client, ev);
        await interaction.update({ content: `✅ Gestión aplicada. Participantes: **${ids.length}/${MAX}**. Cambios: **${changed}**.`, components: [] });
        return true;
    }
    if (interaction.customId === 'pqsp:admin:photo') {
        const modal = new ModalBuilder().setCustomId('pqsp:photo:modal').setTitle('Cambiar foto del evento');
        const upload = new FileUploadBuilder().setCustomId('photo').setMinValues(0).setMaxValues(1).setRequired(false);
        const url = new TextInputBuilder().setCustomId('photo_url').setStyle(TextInputStyle.Short).setRequired(false).setPlaceholder('Pega una URL o escribe QUITAR');
        modal.addLabelComponents(
            new LabelBuilder().setLabel('Foto desde tu galería (opcional)').setFileUploadComponent(upload),
            new LabelBuilder().setLabel('O pega una URL para la imagen').setTextInputComponent(url)
        );
        await interaction.showModal(modal);
        return true;
    }
    if (interaction.customId === 'pqsp:photo:modal') {
        const file = interaction.fields.getUploadedFiles('photo', false)?.first();
        const url = interaction.fields.getTextInputValue('photo_url').trim();
        if (file && !(file.contentType || '').startsWith('image/')) {
            await interaction.reply({ content: '❌ El archivo debe ser una imagen.', flags: [MessageFlags.Ephemeral] });
            return true;
        }
        if (file) ev.image = file.url;
        else if (url.toLowerCase() === 'quitar') ev.image = null;
        else if (url) ev.image = url;
        else {
            await interaction.reply({ content: 'No has seleccionado una foto ni indicado una URL.', flags: [MessageFlags.Ephemeral] });
            return true;
        }
        await saveAndRefresh(client, ev);
        await interaction.reply({ content: '✅ Foto del evento actualizada.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    if (interaction.customId === 'pqsp:admin:edit') {
        const modal = new ModalBuilder().setCustomId('pqsp:edit:modal').setTitle('Editar evento especial');
        modal.addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('text').setLabel('Texto del evento').setStyle(TextInputStyle.Paragraph).setRequired(true).setValue(String(ev.text || '').slice(0, 4000))),
            new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('date').setLabel('Día (AAAA-MM-DD)').setStyle(TextInputStyle.Short).setRequired(true).setValue(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(ev.startAt)))),
            new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('time').setLabel('Hora (HH:MM)').setStyle(TextInputStyle.Short).setRequired(true).setValue(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ev.startAt)))),
            new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('publish').setLabel('ID del canal de publicación').setStyle(TextInputStyle.Short).setRequired(true).setValue(ev.publishChannelId)),
            new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('notice').setLabel('ID del canal de avisos').setStyle(TextInputStyle.Short).setRequired(true).setValue(ev.noticeChannelId))
        );
        await interaction.showModal(modal);
        return true;
    }
    if (interaction.customId === 'pqsp:edit:modal') {
        const date = interaction.fields.getTextInputValue('date').trim();
        const time = interaction.fields.getTextInputValue('time').trim();
        const startAt = madridDate(date, time);
        const publishId = interaction.fields.getTextInputValue('publish').trim();
        const noticeId = interaction.fields.getTextInputValue('notice').trim();
        if (!startAt || startAt.getTime() <= Date.now() || !/^\d{17,20}$/.test(publishId) || !/^\d{17,20}$/.test(noticeId)) {
            await interaction.reply({ content: '❌ Fecha, hora o ID de canal no válido. No se han aplicado cambios.', flags: [MessageFlags.Ephemeral] });
            return true;
        }
        const oldChannel = await client.channels.fetch(ev.publishChannelId).catch(() => null) as TextChannel | null;
        const oldMessage = oldChannel?.isTextBased() && 'messages' in oldChannel && ev.messageId ? await oldChannel.messages.fetch(ev.messageId).catch(() => null) : null;
        ev.text = interaction.fields.getTextInputValue('text');
        ev.startAt = startAt;
        ev.publishChannelId = publishId;
        ev.noticeChannelId = noticeId;
        ev.reminderSent = false;
        const newChannel = await client.channels.fetch(publishId).catch(() => null) as TextChannel | null;
        if (!newChannel?.isTextBased() || !('send' in newChannel)) {
            await interaction.reply({ content: '❌ No se encontró el canal de publicación. No se han guardado los cambios.', flags: [MessageFlags.Ephemeral] });
            return true;
        }
        // Si el canal no cambia, se edita el mismo mensaje. Solo se crea uno nuevo
        // cuando el administrador ha elegido otro canal de publicación.
        if (publishId !== ev.publishChannelId) {
            if (oldMessage) await oldMessage.delete().catch(() => {});
            ev.messageId = null;
        }
        await saveAndRefresh(client, ev);
        await interaction.reply({ content: '✅ Evento actualizado. El recordatorio de 30 minutos se ha recalculado.', flags: [MessageFlags.Ephemeral] });
        return true;
    }
    return true;
}
