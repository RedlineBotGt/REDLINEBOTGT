import { 
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder, 
    ChannelSelectMenuBuilder, 
    RoleSelectMenuBuilder,
    StringSelectMenuBuilder,
    ChannelType, 
    ButtonInteraction,
    ModalBuilder, 
    TextInputBuilder, 
    TextInputStyle,
    LabelBuilder,
    FileUploadBuilder,
    ModalSubmitInteraction, 
    TextChannel, 
    EmbedBuilder,
    Client
} from 'discord.js';
import { getCollections } from './encuestastorage';

// Evita que un mismo envío de modal publique dos encuestas si Discord dispara
// la misma interacción más de una vez dentro del proceso.
const handledPollSubmissions = new Set<string>();

// 1. Paso inicial: Menús desplegables para configuración previa
export async function handleEncuestaStart(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_btn_encuesta_create') return false;
    if (await rejectPollManagement(interaction)) return true;

    const actions = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('encuesta_flow_create').setLabel('Crear encuesta').setStyle(ButtonStyle.Success).setEmoji('➕'),
        new ButtonBuilder().setCustomId('encuesta_flow_manage').setLabel('Editar / Gestionar').setStyle(ButtonStyle.Primary).setEmoji('📂')
    );
    await interaction.reply({
        content: '📊 **Gestión de encuestas**\n¿Qué quieres hacer?',
        components: [actions],
        ephemeral: true
    });
    return true;
}

export async function handleEncuestaFlow(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId === 'encuesta_flow_manage') {
        if (await rejectPollManagement(interaction)) return true;
        const { activePollsCol } = await getCollections();
        const polls = await activePollsCol.find({ guildId: interaction.guildId }).sort({ createdAt: -1 }).limit(25).toArray();
        if (!polls.length) {
            await interaction.update({ content: '📂 Todavía no hay encuestas guardadas en la base de datos.', components: [] });
            return true;
        }
        const select = new StringSelectMenuBuilder()
            .setCustomId('encuesta_manage_select')
            .setPlaceholder('Selecciona una encuesta para gestionarla...');
        for (const poll of polls) {
            const channel = await interaction.guild?.channels.fetch(poll.publishChannelId).catch(() => null);
            const channelName = channel?.name || 'canal no disponible';
            const status = poll.cancelled ? 'Cancelada' : poll.closed ? 'Finalizada' : 'Activa';
            select.addOptions({
                label: (poll.title || 'Encuesta sin título').slice(0, 100),
                description: ('#' + channelName + ' · ' + status).slice(0, 100),
                value: poll.messageId
            });
        }
        await interaction.update({
            content: '📂 **Encuestas guardadas**\nCada opción muestra el canal donde se publicó. Selecciona una para ver sus opciones de gestión.',
            components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)]
        });
        return true;
    }
    if (interaction.customId !== 'encuesta_flow_create') return false;
    if (await rejectPollManagement(interaction)) return true;

    const selectPublishChannel = new ChannelSelectMenuBuilder()
        .setCustomId('encuesta_pre_publish_channel')
        .setPlaceholder('Canal destino de la encuesta...')
        .addChannelTypes(ChannelType.GuildText);

    const selectAvisoChannel = new ChannelSelectMenuBuilder()
        .setCustomId('encuesta_pre_aviso_channel')
        .setPlaceholder('Canal avisos (reacciones)...');

    const selectRole = new RoleSelectMenuBuilder()
        .setCustomId('encuesta_pre_role')
        .setPlaceholder('Rol a mencionar (opcional)...')
        .setMinValues(0)
        .setMaxValues(1);

    const selectDuration = new StringSelectMenuBuilder()
        .setCustomId('encuesta_pre_duration')
        .setPlaceholder('Duración (en días hasta 15)...')
        .addOptions(
            Array.from({ length: 15 }, (_, i) => ({
                label: `${i + 1} ${i === 0 ? 'día' : 'días'}`,
                value: String(i + 1)
            }))
        );

    const rowButton = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId('encuesta_btn_open_modal')
            .setLabel('Siguiente: Rellenar Título, Descripción y Opciones')
            .setStyle(ButtonStyle.Primary)
    );

    await interaction.reply({
        content: '📊 **Configuración de Encuesta:** Selecciona las opciones en los menús desplegables y pulsa el botón:',
        components: [
            new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(selectPublishChannel),
            new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(selectAvisoChannel),
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectDuration),
            new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(selectRole)
        ],
        ephemeral: true
    });

    await interaction.followUp({
        content: '➡️ Cuando termines de configurar los menús, pulsa para continuar:',
        components: [rowButton],
        ephemeral: true
    });

    return true;
}

// 2. Maneja las selecciones de los menús previos (Corregido con deferUpdate para evitar error 10062)
export async function handleEncuestaPreSelections(interaction: any): Promise<boolean> {
    if (!['encuesta_pre_publish_channel', 'encuesta_pre_aviso_channel', 'encuesta_pre_duration', 'encuesta_pre_role'].includes(interaction.customId)) {
        return false;
    }
    if (await rejectPollManagement(interaction)) return true;

    // ⚡ Evita que Discord invalide la interacción si MongoDB tarda unos milisegundos
    await interaction.deferUpdate({ ephemeral: true }).catch(() => {});

    const { pendingPollsCol } = await getCollections();
    const updateData: any = {};

    if (interaction.customId === 'encuesta_pre_publish_channel') {
        updateData.publishChannelId = interaction.values[0];
    } else if (interaction.customId === 'encuesta_pre_aviso_channel') {
        updateData.avisoChannelId = interaction.values[0];
    } else if (interaction.customId === 'encuesta_pre_duration') {
        updateData.durationDays = parseInt(interaction.values[0], 10);
    } else if (interaction.customId === 'encuesta_pre_role') {
        updateData.roleId = interaction.values[0] || null;
    }

    await pendingPollsCol.updateOne(
        { userId: interaction.user.id },
        { $set: { userId: interaction.user.id, guildId: interaction.guildId, ...updateData } },
        { upsert: true }
    );

    await interaction.editReply({ content: '✅ Selección guardada correctamente. Continúa con los demás menús o pulsa el botón.' });
    return true;
}

// 3. Abre el formulario modal para el contenido de la encuesta
export async function handleEncuestaOpenModalButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'encuesta_btn_open_modal') return false;
    if (await rejectPollManagement(interaction)) return true;

    const { pendingPollsCol } = await getCollections();
    const pollData = await pendingPollsCol.findOne({ userId: interaction.user.id });

    if (!pollData || !pollData.publishChannelId || !pollData.avisoChannelId || !pollData.durationDays) {
        await interaction.reply({
            content: '❌ Debes configurar obligatoriamente todos los campos en los menús desplegables antes de abrir el formulario.',
            ephemeral: true
        });
        return true;
    }

    const modal = new ModalBuilder()
        .setCustomId('modal_encuesta_final')
        .setTitle('Formulario de Encuesta');

    const titleInput = new TextInputBuilder()
        .setCustomId('encuesta_title')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Ej: Qué circuito corremos la próxima semana?')
        .setRequired(true);

    const descInput = new TextInputBuilder()
        .setCustomId('encuesta_desc')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Escribe los detalles o contexto de la votación...')
        .setRequired(true);

    const optionsInput = new TextInputBuilder()
        .setCustomId('encuesta_options_block')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('1️⃣ Monza\n2️⃣ Spa-Francorchamps\n3️⃣ Silverstone')
        .setRequired(true);

    const imageInput = new FileUploadBuilder()
        .setCustomId('encuesta_image')
        .setMinValues(0)
        .setMaxValues(1)
        .setRequired(false);

    modal.addLabelComponents(
        new LabelBuilder().setLabel('Título').setTextInputComponent(titleInput),
        new LabelBuilder().setLabel('Descripción').setTextInputComponent(descInput),
        new LabelBuilder().setLabel('Opciones (icono + opción por fila)').setTextInputComponent(optionsInput),
        new LabelBuilder()
            .setLabel('Imagen de la encuesta (opcional)')
            .setDescription('Puedes elegir una imagen de la galería de tu móvil')
            .setFileUploadComponent(imageInput)
    );

    await interaction.showModal(modal);
    return true;
}

// 4. Procesa el envío del modal, publica el mensaje y programa la encuesta
export async function handleEncuestaFinalSubmit(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId !== 'modal_encuesta_final') return false;
    if (await rejectPollManagement(interaction)) return true;

    // Protección idempotente: una misma interacción solo puede publicar una vez.
    if (handledPollSubmissions.has(interaction.id)) return true;
    handledPollSubmissions.add(interaction.id);

    // Confirmar la interacción inmediatamente; la publicación y las reacciones
    // pueden tardar más de los 3 segundos que Discord concede para responder.
    try {
        await interaction.deferReply({ ephemeral: true });
    } catch (error) {
        console.error('No se pudo confirmar el envío de la encuesta:', error);
        return true;
    }

    try {
        const title = interaction.fields.getTextInputValue('encuesta_title').trim();
        const description = interaction.fields.getTextInputValue('encuesta_desc').trim();
        const optionsRaw = interaction.fields.getTextInputValue('encuesta_options_block');
        const uploadedImage = interaction.fields.getUploadedFiles('encuesta_image', false)?.first();

        const { pendingPollsCol, activePollsCol } = await getCollections();
        const pollData = await pendingPollsCol.findOne({ userId: interaction.user.id });

        if (!pollData || !pollData.publishChannelId || !pollData.avisoChannelId || !pollData.durationDays || !interaction.guild) {
            await interaction.editReply({ content: '❌ Faltan datos de configuración. Por favor, vuelve a iniciar la encuesta desde el panel.' });
            return true;
        }

        const lines = optionsRaw.split('\n').map(l => l.trim()).filter(l => l.length > 0);
        if (lines.length < 2) {
            await interaction.editReply({ content: '❌ Debes introducir al menos 2 opciones (formato: [icono] [espacio] [opción] por cada fila).' });
            return true;
        }

        const parsedOptions = lines.map((optStr: string) => {
            const match = optStr.match(/^(\p{Extended_Pictographic}|\p{Emoji_Component}|\p{Symbol})+/u);
            const emoji = match ? match[0] : '📌';
            const text = optStr.replace(emoji, '').trim();
            return { raw: optStr, emoji, text };
        });

        const uniqueEmojis = new Set(parsedOptions.map(o => o.emoji));
        if (uniqueEmojis.size !== parsedOptions.length) {
            await interaction.editReply({ content: '❌ Cada opción debe tener un emoji distinto para que los votos se contabilicen correctamente.' });
            return true;
        }

        const durationDays = pollData.durationDays;
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + durationDays);
        const unixTimestamp = Math.floor(expiresAt.getTime() / 1000);

        const embed = new EmbedBuilder()
            .setColor(0x00AAFF)
            .setTitle(title)
            .setDescription(
                `${description}\n\n` +
                `🕒 **Duración:** ${durationDays} ${durationDays === 1 ? 'día' : 'días'} (Expira: <t:${unixTimestamp}:R>)\n\n` +
                parsedOptions.map((o: any) => `${o.emoji} ${o.text}`).join('\n\n')
            )
            .setFooter({ text: `Encuesta creada por ${interaction.guild.name}` })
            .setTimestamp();

        if (uploadedImage?.contentType?.startsWith('image/')) {
            embed.setImage(uploadedImage.url);
        }

        const publishChannel = await interaction.guild.channels.fetch(pollData.publishChannelId) as TextChannel;
        if (!publishChannel || !publishChannel.isTextBased() || !('send' in publishChannel)) {
            await interaction.editReply({ content: '❌ El canal de publicación seleccionado no es válido.' });
            return true;
        }

        const roleId = pollData.roleId || null;
        const pollMessage = await publishChannel.send({
            content: roleId ? `<@&${roleId}>` : undefined,
            allowedMentions: roleId ? { roles: [roleId] } : { parse: [] },
            embeds: [embed]
        });

        for (const option of parsedOptions) {
            try {
                await pollMessage.react(option.emoji);
            } catch (error) {
                console.error(`No se pudo añadir la reacción ${option.emoji}:`, error);
            }
        }

        const pollControls = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`encuesta_edit:${pollMessage.id}`).setLabel('Modificar encuesta').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(`encuesta_cancel:${pollMessage.id}`).setLabel('Cancelar encuesta').setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setCustomId(`encuesta_finish:${pollMessage.id}`).setLabel('Finalizar encuesta').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`encuesta_consult:${pollMessage.id}`).setLabel('Consultar resultados').setStyle(ButtonStyle.Secondary).setEmoji('📊')
        );
        await pollMessage.edit({ components: [pollControls] });

        await activePollsCol.insertOne({
            guildId: interaction.guildId,
            messageId: pollMessage.id,
            publishChannelId: pollData.publishChannelId,
            avisoChannelId: pollData.avisoChannelId,
            roleId,
            title,
            description,
            options: parsedOptions,
            durationDays,
            expiresAt,
            closed: false,
            createdAt: new Date(),
            creationInteractionId: interaction.id,
            imageUrl: uploadedImage?.contentType?.startsWith('image/') ? uploadedImage.url : null
        });

        await pendingPollsCol.deleteOne({ userId: interaction.user.id });
        await interaction.editReply({ content: `✅ ¡Encuesta publicada con éxito! Estará activa durante ${durationDays} días.` });
    } catch (error) {
        console.error('Error al publicar la encuesta:', error);
        await interaction.editReply({ content: '❌ Hubo un error al publicar la encuesta o guardar en la base de datos. Revisa los registros antes de volver a enviarla.' }).catch(() => {});
    }

    return true;
}


/** Comprueba que quien gestiona la encuesta sea administrador o staff. */
function canManagePoll(interaction: any): boolean {
    const isOwner = Boolean(interaction.guild && interaction.user?.id === interaction.guild.ownerId);
    const member = interaction.member;
    const roleIds = member?.roles?.cache ? Array.from(member.roles.cache.keys()) : [];
    return isOwner || roleIds.includes('1462964758071214131');
}

async function rejectPollManagement(interaction: any): Promise<boolean> {
    if (canManagePoll(interaction)) return false;
    const message = '❌ Solo el propietario del servidor o el rol Dirección pueden gestionar las encuestas.';
    if (interaction.deferred || interaction.replied) {
        await interaction.followUp({ content: message, ephemeral: true }).catch(() => {});
    } else {
        await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
    }
    return true;
}

function buildPollEmbed(poll: any): EmbedBuilder {
    const expiresAt = Math.floor(new Date(poll.expiresAt).getTime() / 1000);
    const durationText = poll.durationDays
        ? `Duración: ${poll.durationDays} ${poll.durationDays === 1 ? 'día' : 'días'}`
        : 'Encuesta activa';
    return new EmbedBuilder()
        .setColor(0x00AAFF)
        .setTitle(poll.title)
        .setDescription(
            `${poll.description || ''}\n\n🕒 **${durationText}** (Expira: <t:${expiresAt}:R>)\n\n` +
            poll.options.map((o: any) => `${o.emoji} ${o.text}`).join('\n\n')
        )
        .setFooter({ text: 'Encuesta activa · REDLINE BOT GT' });
}

/**
 * Cierra una encuesta activa y publica el recuento final de votos y participantes.
 * Se comparte entre el botón manual y el cierre automático.
 */
async function publishPollResults(guild: any, poll: any, activePollsCol: any, closedBy: string): Promise<void> {
    const publishChannel = await guild.channels.fetch(poll.publishChannelId).catch(() => null) as TextChannel;
    if (!publishChannel || !publishChannel.isTextBased() || !('messages' in publishChannel)) {
        throw new Error('No se encuentra el canal de publicación de la encuesta.');
    }

    const message = await publishChannel.messages.fetch(poll.messageId).catch(() => null);
    if (!message) throw new Error('No se encuentra el mensaje original de la encuesta.');

    const results: Array<{ emoji: string; text: string; votes: number }> = [];
    let totalVotes = 0;
    const participantIds = new Set<string>();

    for (const option of poll.options) {
        const reaction = message.reactions.cache.find((r: any) =>
            r.emoji.toString() === option.emoji || r.emoji.name === option.emoji
        );
        let voteCount = 0;
        if (reaction) {
            let after: string | undefined;
            let fetchedUsers: any;
            do {
                fetchedUsers = await reaction.users.fetch({ limit: 100, ...(after ? { after } : {}) });
                const humanUsers = fetchedUsers.filter((u: any) => !u.bot);
                voteCount += humanUsers.size;
                for (const voter of humanUsers.values()) participantIds.add(voter.id);
                after = fetchedUsers.size === 100 ? fetchedUsers.last()?.id : undefined;
            } while (after);
        }
        totalVotes += voteCount;
        results.push({ emoji: option.emoji, text: option.text, votes: voteCount });
    }

    const resultsWithPercentage = results.map(option => ({
        ...option,
        percentage: totalVotes > 0 ? ((option.votes / totalVotes) * 100).toFixed(1) : '0.0'
    }));

    const finalEmbed = new EmbedBuilder()
        .setColor(0xFF5500)
        .setTitle(`🔴 [RESULTADOS FINALES] ${poll.title}`)
        .setDescription(
            `La votación ha finalizado.\n\n` +
            `📊 **Total de votos emitidos:** ${totalVotes}\n` +
            `👥 **Miembros participantes:** ${participantIds.size}\n\n` +
            resultsWithPercentage.map(option =>
                `${option.emoji} ➔ **${option.votes} ${option.votes === 1 ? 'voto' : 'votos'} a favor** de ${option.text} (**${option.percentage}%**)`
            ).join('\n')
        )
        .setFooter({ text: `Encuesta finalizada: ${closedBy}` })
        .setTimestamp();

    await publishChannel.send({ embeds: [finalEmbed] });

    const closedEmbed = EmbedBuilder.from(message.embeds[0] || new EmbedBuilder())
        .setColor(0x777777)
        .setTitle(`🔴 [FINALIZADA] ${poll.title}`)
        .setFooter({ text: `Encuesta finalizada: ${closedBy}` })
        .setTimestamp();
    await message.reactions.removeAll().catch(() => {});
    await message.edit({ embeds: [closedEmbed], components: [] }).catch(() => {});

    await activePollsCol.updateOne(
        { _id: poll._id },
        { $set: { closed: true, closedAt: new Date(), closedBy }, $unset: { closing: '', closingAt: '' } }
    );
}

/** Genera una fotografía privada de los votos actuales sin cerrar ni modificar la encuesta. */
async function buildLivePollResults(guild: any, poll: any): Promise<EmbedBuilder> {
    const channel = await guild.channels.fetch(poll.publishChannelId).catch(() => null) as TextChannel;
    if (!channel || !channel.isTextBased() || !('messages' in channel)) {
        throw new Error('No se encuentra el canal de publicación de la encuesta.');
    }
    const message = await channel.messages.fetch(poll.messageId).catch(() => null);
    if (!message) throw new Error('No se encuentra el mensaje original de la encuesta.');

    const participantIds = new Set<string>();
    const results: Array<{ emoji: string; text: string; votes: number }> = [];
    let totalVotes = 0;

    for (const option of poll.options || []) {
        const reaction = message.reactions.cache.find((r: any) =>
            r.emoji.toString() === option.emoji || r.emoji.name === option.emoji
        );
        let votes = 0;
        if (reaction) {
            let after: string | undefined;
            let batch: any;
            do {
                batch = await reaction.users.fetch({ limit: 100, ...(after ? { after } : {}) });
                const humans = batch.filter((u: any) => !u.bot);
                votes += humans.size;
                for (const voter of humans.values()) participantIds.add(voter.id);
                after = batch.size === 100 ? batch.last()?.id : undefined;
            } while (after);
        }
        totalVotes += votes;
        results.push({ emoji: option.emoji, text: option.text, votes });
    }

    return new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('📊 Resultados provisionales · ' + poll.title)
        .setDescription(
            '**Participantes únicos:** ' + participantIds.size + '\n' +
            '**Votos emitidos:** ' + totalVotes + '\n\n' +
            results.map(option => {
                const percentage = totalVotes ? ((option.votes / totalVotes) * 100).toFixed(1) : '0.0';
                return option.emoji + ' **' + option.text + '**\n' +
                    option.votes + ' ' + (option.votes === 1 ? 'voto' : 'votos') + ' · ' + percentage + '%';
            }).join('\n\n')
        )
        .setFooter({ text: 'Consulta privada para Dirección · La encuesta sigue activa' })
        .setTimestamp();
}

export async function handlePollManagement(interaction: any): Promise<boolean> {
    const manageSelect = interaction.customId === 'encuesta_manage_select';
    const editMatch = /^encuesta_edit:(.+)$/.exec(interaction.customId || '');
    const cancelMatch = /^encuesta_cancel:(.+)$/.exec(interaction.customId || '');
    const finishMatch = /^encuesta_finish:(.+)$/.exec(interaction.customId || '');
    const consultMatch = /^encuesta_consult:(.+)$/.exec(interaction.customId || '');
    const modalMatch = /^encuesta_edit_modal:(.+)$/.exec(interaction.customId || '');
    const contentMatch = /^encuesta_edit_content:(.+)$/.exec(interaction.customId || '');
    const avisoMatch = /^encuesta_edit_aviso:(.+)$/.exec(interaction.customId || '');
    const roleMatch = /^encuesta_edit_role:(.+)$/.exec(interaction.customId || '');
    const durationMatch = /^encuesta_edit_duration:(.+)$/.exec(interaction.customId || '');
    const removeImageMatch = /^encuesta_edit_image_remove:(.+)$/.exec(interaction.customId || '');
    if (!manageSelect && !editMatch && !cancelMatch && !finishMatch && !consultMatch && !modalMatch && !contentMatch &&
        !avisoMatch && !roleMatch && !durationMatch && !removeImageMatch) return false;

    if (!canManagePoll(interaction)) {
        await interaction.reply({ content: '❌ Solo el propietario del servidor o el rol Dirección pueden gestionar las encuestas.', ephemeral: true });
        return true;
    }

    const match = editMatch || cancelMatch || finishMatch || consultMatch || modalMatch || contentMatch ||
        avisoMatch || roleMatch || durationMatch || removeImageMatch;
    const messageId = manageSelect ? interaction.values[0] : match![1];
    const { activePollsCol } = await getCollections();
    const poll = await activePollsCol.findOne({ messageId });
    if (!poll) {
        await interaction.reply({ content: 'No se encontró esa encuesta en la base de datos.', ephemeral: true });
        return true;
    }
    if ((manageSelect || editMatch) && (poll.closed || poll.cancelled)) {
        const status = poll.cancelled ? 'cancelada' : 'finalizada';
        await interaction.reply({ content: `ℹ️ **${poll.title}** está ${status}. Se publicó en <#${poll.publishChannelId}>. El registro se conserva en la base de datos, pero ya no se puede editar.`, ephemeral: true });
        return true;
    }
    if (consultMatch) {
        if (poll.closed || poll.cancelled) {
            await interaction.reply({ content: 'Esta encuesta ya está finalizada o cancelada. Puedes consultar los resultados finales publicados.', ephemeral: true });
            return true;
        }
        await interaction.deferReply({ ephemeral: true });
        try {
            const liveResults = await buildLivePollResults(interaction.guild, poll);
            await interaction.editReply({ embeds: [liveResults] });
        } catch (error) {
            console.error('Error consultando resultados provisionales:', error);
            await interaction.editReply({ content: '❌ No se pudieron consultar los votos actuales. Revisa los registros del bot.' });
        }
        return true;
    }

    if (poll.closed || poll.cancelled) {
        await interaction.reply({ content: 'Esta encuesta ya no está activa.', ephemeral: true });
        return true;
    }

    const getOriginalMessage = async () => {
        const channel = await interaction.guild.channels.fetch(poll.publishChannelId).catch(() => null);
        return channel?.isTextBased() && 'messages' in channel
            ? await channel.messages.fetch(messageId).catch(() => null)
            : null;
    };

    const buildControls = () => new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('encuesta_edit:' + messageId).setLabel('Modificar encuesta').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('encuesta_cancel:' + messageId).setLabel('Cancelar encuesta').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('encuesta_finish:' + messageId).setLabel('Finalizar encuesta').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('encuesta_consult:' + messageId).setLabel('Consultar resultados').setStyle(ButtonStyle.Secondary).setEmoji('📊')
    );

    if (editMatch || manageSelect) {
        const avisoSelect = new ChannelSelectMenuBuilder()
            .setCustomId('encuesta_edit_aviso:' + messageId)
            .setPlaceholder('Cambiar canal de avisos...')
            .addChannelTypes(ChannelType.GuildText);
        const roleSelect = new RoleSelectMenuBuilder()
            .setCustomId('encuesta_edit_role:' + messageId)
            .setPlaceholder('Cambiar o quitar rol mencionado...')
            .setMinValues(0)
            .setMaxValues(1);
        const durationSelect = new StringSelectMenuBuilder()
            .setCustomId('encuesta_edit_duration:' + messageId)
            .setPlaceholder('Duración actual: ' + (poll.durationDays || '?') + ' días')
            .addOptions(Array.from({ length: 15 }, (_, i) => ({
                label: (i + 1) + ' ' + (i === 0 ? 'día' : 'días'),
                value: String(i + 1),
                default: Number(poll.durationDays) === i + 1
            })));
        const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId('encuesta_edit_content:' + messageId).setLabel('Editar texto, opciones e imagen').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('encuesta_edit_image_remove:' + messageId).setLabel('Quitar imagen').setStyle(ButtonStyle.Secondary)
        );
        await interaction.reply({
            content: '🛠️ **Modificar encuesta**\nPuedes cambiar cada ajuste por separado. El canal donde está publicada no se puede cambiar para proteger los votos y las reacciones.',
            components: [
                new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(avisoSelect),
                new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleSelect),
                new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(durationSelect),
                buttons
            ],
            ephemeral: true
        });
        return true;
    }

    if (avisoMatch || roleMatch || durationMatch) {
        await interaction.deferUpdate();
        const update: any = { updatedAt: new Date() };
        if (avisoMatch) update.avisoChannelId = interaction.values[0];
        if (roleMatch) update.roleId = interaction.values?.[0] || null;
        if (durationMatch) {
            const days = Number(interaction.values[0]);
            if (!Number.isInteger(days) || days < 1 || days > 15) {
                await interaction.followUp({ content: '❌ Duración no válida.', ephemeral: true });
                return true;
            }
            const expiresAt = new Date();
            expiresAt.setDate(expiresAt.getDate() + days);
            update.durationDays = days;
            update.expiresAt = expiresAt;
        }
        await activePollsCol.updateOne({ _id: poll._id, closed: { $ne: true } }, { $set: update });
        const updatedPoll = { ...poll, ...update };
        const message = await getOriginalMessage();
        if (message) {
            const embed = buildPollEmbed(updatedPoll);
            const imageUrl = poll.imageUrl || message.embeds[0]?.image?.url;
            if (imageUrl) embed.setImage(imageUrl);
            await message.edit({
                content: Object.prototype.hasOwnProperty.call(update, 'roleId') && update.roleId
                    ? '<@&' + update.roleId + '>'
                    : (Object.prototype.hasOwnProperty.call(update, 'roleId') ? '' : message.content),
                allowedMentions: Object.prototype.hasOwnProperty.call(update, 'roleId')
                    ? (update.roleId ? { roles: [update.roleId] } : { parse: [] })
                    : undefined,
                embeds: [embed],
                components: [buildControls()]
            });
        }
        await interaction.followUp({ content: '✅ Ajuste actualizado. Los votos y las reacciones se mantienen.', ephemeral: true });
        return true;
    }

    if (contentMatch) {
        const modal = new ModalBuilder()
            .setCustomId('encuesta_edit_modal:' + messageId)
            .setTitle('Modificar contenido');
        const titleInput = new TextInputBuilder().setCustomId('edit_title').setStyle(TextInputStyle.Short)
            .setRequired(false).setValue(poll.title || '').setMaxLength(256);
        const descInput = new TextInputBuilder().setCustomId('edit_desc').setStyle(TextInputStyle.Paragraph)
            .setRequired(false).setValue(poll.description || '').setMaxLength(4000);
        const optionsInput = new TextInputBuilder().setCustomId('edit_options').setStyle(TextInputStyle.Paragraph)
            .setRequired(false).setValue((poll.options || []).map((o: any) => o.emoji + ' ' + o.text).join('\n')).setMaxLength(4000);
        const imageInput = new FileUploadBuilder().setCustomId('edit_image').setMinValues(0).setMaxValues(1).setRequired(false);
        modal.addLabelComponents(
            new LabelBuilder().setLabel('Título').setTextInputComponent(titleInput),
            new LabelBuilder().setLabel('Descripción').setTextInputComponent(descInput),
            new LabelBuilder().setLabel('Opciones (emoji + texto, una por línea)').setTextInputComponent(optionsInput),
            new LabelBuilder().setLabel('Sustituir imagen (opcional)')
                .setDescription('Si no adjuntas otra imagen, se conserva la actual. Usa «Quitar imagen» en el menú para eliminarla.')
                .setFileUploadComponent(imageInput)
        );
        await interaction.showModal(modal);
        return true;
    }

    if (removeImageMatch) {
        const message = await getOriginalMessage();
        if (!message) {
            await interaction.reply({ content: '❌ No encuentro el mensaje original de la encuesta.', ephemeral: true });
            return true;
        }
        const embed = EmbedBuilder.from(message.embeds[0] || new EmbedBuilder()).setImage(null);
        await activePollsCol.updateOne({ _id: poll._id, closed: { $ne: true } }, { $set: { imageUrl: null, updatedAt: new Date() } });
        await message.edit({ embeds: [embed], components: [buildControls()] });
        await interaction.reply({ content: '✅ Imagen eliminada. Los votos se mantienen.', ephemeral: true });
        return true;
    }

    if (cancelMatch) {
        await activePollsCol.updateOne({ _id: poll._id, closed: { $ne: true } }, { $set: { closed: true, cancelled: true, cancelledAt: new Date() } });
        const message = await getOriginalMessage();
        if (message) {
            const cancelledEmbed = EmbedBuilder.from(message.embeds[0] || new EmbedBuilder())
                .setColor(0x777777)
                .setTitle('🚫 [CANCELADA] ' + poll.title)
                .setFooter({ text: 'Encuesta cancelada por administración' })
                .setTimestamp();
            await message.reactions.removeAll().catch(() => {});
            await message.edit({ embeds: [cancelledEmbed], components: [] }).catch(() => {});
        }
        await interaction.reply({ content: '🚫 Encuesta cancelada. No se publicarán resultados finales y el registro se conserva.', ephemeral: true });
        return true;
    }

    if (finishMatch) {
        await interaction.deferReply({ ephemeral: true });
        const claim = await activePollsCol.updateOne(
            { _id: poll._id, closed: { $ne: true }, closing: { $ne: true } },
            { $set: { closing: true, closingAt: new Date() } }
        );
        if (!claim.modifiedCount) {
            await interaction.editReply({ content: 'La encuesta ya se está finalizando o ha dejado de estar activa.' });
            return true;
        }
        try {
            await publishPollResults(interaction.guild, poll, activePollsCol, 'manualmente por ' + interaction.user.tag);
            await interaction.editReply({ content: '✅ Encuesta finalizada y resultados publicados.' });
        } catch (error) {
            await activePollsCol.updateOne({ _id: poll._id }, { $unset: { closing: '', closingAt: '' } });
            console.error('Error al finalizar manualmente la encuesta:', error);
            await interaction.editReply({ content: '❌ No se pudo finalizar la encuesta. No se ha marcado como cerrada; revisa los registros.' });
        }
        return true;
    }

    // Envío del formulario de contenido: los campos vienen precargados.
    await interaction.deferReply({ ephemeral: true });
    const title = interaction.fields.getTextInputValue('edit_title').trim() || poll.title;
    const description = interaction.fields.getTextInputValue('edit_desc').trim();
    const optionsRaw = interaction.fields.getTextInputValue('edit_options').trim();
    const uploadedImage = interaction.fields.getUploadedFiles('edit_image', false)?.first();

    let options = poll.options || [];
    if (optionsRaw) {
        const lines = optionsRaw.split('\n').map((line: string) => line.trim()).filter(Boolean);
        if (lines.length < 2) {
            await interaction.editReply({ content: '❌ Debes mantener al menos dos opciones de respuesta.' });
            return true;
        }
        options = lines.map((raw: string) => {
            const emojiMatch = raw.match(/^(\p{Extended_Pictographic}|\p{Emoji_Component}|\p{Symbol})+/u);
            const emoji = emojiMatch ? emojiMatch[0] : '📌';
            return { raw, emoji, text: raw.replace(emoji, '').trim() };
        });
        const uniqueEmojis = new Set(options.map((o: any) => o.emoji));
        if (uniqueEmojis.size !== options.length) {
            await interaction.editReply({ content: '❌ Cada opción debe tener un emoji distinto para conservar correctamente los votos.' });
            return true;
        }
    }

    const message = await getOriginalMessage();
    if (!message) {
        await interaction.editReply({ content: '❌ No encuentro el mensaje original de la encuesta.' });
        return true;
    }

    const oldEmojis = new Set((poll.options || []).map((o: any) => o.emoji));
    const newEmojis = new Set(options.map((o: any) => o.emoji));
    for (const oldOption of poll.options || []) {
        if (!newEmojis.has(oldOption.emoji)) {
            const reaction = message.reactions.cache.find((r: any) =>
                r.emoji.toString() === oldOption.emoji || r.emoji.name === oldOption.emoji
            );
            if (reaction) {
                const voters = await reaction.users.fetch().catch(() => null);
                if (voters) {
                    for (const voterId of voters.keys()) await reaction.users.remove(voterId).catch(() => {});
                }
            }
        }
    }
    for (const option of options) {
        if (!oldEmojis.has(option.emoji)) {
            await message.react(option.emoji).catch((err: any) => console.error('No se pudo añadir reacción de nueva opción:', err));
        }
    }

    const imageUrl = uploadedImage?.contentType?.startsWith('image/')
        ? uploadedImage.url
        : (poll.imageUrl || message.embeds[0]?.image?.url || null);
    const updatedPoll = { ...poll, title, description, options, imageUrl };
    const updatedEmbed = buildPollEmbed(updatedPoll);
    if (imageUrl) updatedEmbed.setImage(imageUrl);
    await activePollsCol.updateOne(
        { _id: poll._id, closed: { $ne: true } },
        { $set: { title, description, options, imageUrl, updatedAt: new Date() } }
    );
    await message.edit({ embeds: [updatedEmbed], components: [buildControls()] });
    await interaction.editReply({ content: '✅ Encuesta modificada. Se han conservado los votos de las opciones que mantienen su emoji; las opciones nuevas empiezan sin votos.' });
    return true;
}
// Canal único para notificaciones de reacciones de todas las encuestas.
const POLL_REACTION_NOTICE_CHANNEL_ID = '1578174171219763372';

// 5. Maneja las reacciones de los usuarios y envía aviso al canal centralizado
export async function handleEncuestaReactionAdd(reaction: any, user: any) {
    try {
        if (user.bot) return;

        if (reaction.partial) await reaction.fetch();
        if (reaction.message.partial) await reaction.message.fetch();

        const { activePollsCol, voteNotificationsCol } = await getCollections();
        const poll = await activePollsCol.findOne({ messageId: reaction.message.id });
        if (!poll || poll.closed || poll.cancelled) return;

        if (poll.expiresAt && new Date() > new Date(poll.expiresAt)) {
            return; 
        }

        const emojiValue = reaction.emoji.id ? `<:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji.name;

        const matchedOption = poll.options.find((o: any) => 
            o.emoji === emojiValue || 
            o.emoji === reaction.emoji.name || 
            emojiValue.includes(o.emoji) ||
            o.emoji.includes(reaction.emoji.name)
        );

        if (!matchedOption) return;

        // Un mismo voto puede llegar a más de un proceso durante un redeploy.
        // MongoDB aplica una clave única compartida para evitar avisos duplicados.
        const emojiKey = reaction.emoji.id || reaction.emoji.name || emojiValue;
        const timeBucket = Math.floor(Date.now() / 30000);
        try {
            await voteNotificationsCol.insertOne({
                messageId: reaction.message.id,
                userId: user.id,
                emojiKey,
                timeBucket,
                createdAt: new Date()
            });
        } catch (dedupeError: any) {
            if (dedupeError?.code === 11000) return;
            throw dedupeError;
        }

        const guild = reaction.message.guild;
        if (!guild) return;

        const avisoChannel = await guild.channels.fetch(POLL_REACTION_NOTICE_CHANNEL_ID).catch(() => null) as TextChannel;
        if (!avisoChannel || !avisoChannel.isTextBased()) return;

        const avisoEmbed = new EmbedBuilder()
            .setColor(0x00FF00)
            .setTitle('🔔 Nuevo Voto Registrado')
            .setDescription(`**Encuesta:** ${poll.title}\n**Usuario:** <@${user.id}> (${user.tag})\n**Ha votado por:** ${matchedOption.emoji} ${matchedOption.text}`)
            .setTimestamp();

        await avisoChannel.send({ embeds: [avisoEmbed] });

    } catch (error) {
        console.error('Error al registrar voto de encuesta:', error);
    }
}

// 6. Worker que evalúa el cierre de encuestas, calcula porcentajes, empates y publica resultados
export function setupPollSystem(client: Client) {
    // Añade los controles también a las encuestas que ya estaban activas antes de esta actualización.
    void (async () => {
        try {
            const { activePollsCol } = await getCollections();
            const activePolls = await activePollsCol.find({ closed: { $ne: true }, cancelled: { $ne: true } }).toArray();
            for (const poll of activePolls) {
                try {
                    const guild = await client.guilds.fetch(poll.guildId).catch(() => null);
                    const channel = guild ? await guild.channels.fetch(poll.publishChannelId).catch(() => null) as TextChannel : null;
                    const message = channel?.isTextBased() ? await channel.messages.fetch(poll.messageId).catch(() => null) : null;
                    if (!message) continue;
                    const controls = new ActionRowBuilder<ButtonBuilder>().addComponents(
                        new ButtonBuilder().setCustomId(`encuesta_edit:${poll.messageId}`).setLabel('Modificar encuesta').setStyle(ButtonStyle.Primary),
                        new ButtonBuilder().setCustomId(`encuesta_cancel:${poll.messageId}`).setLabel('Cancelar encuesta').setStyle(ButtonStyle.Danger),
                        new ButtonBuilder().setCustomId(`encuesta_finish:${poll.messageId}`).setLabel('Finalizar encuesta').setStyle(ButtonStyle.Success),
                        new ButtonBuilder().setCustomId(`encuesta_consult:${poll.messageId}`).setLabel('Consultar resultados').setStyle(ButtonStyle.Secondary).setEmoji('📊')
                    );
                    await message.edit({ components: [controls] }).catch(() => {});
                } catch (pollError) {
                    console.error(`No se pudieron añadir controles a la encuesta ${poll.messageId}:`, pollError);
                }
            }
        } catch (error) {
            console.error('Error preparando controles de encuestas activas:', error);
        }
    })();
    setInterval(async () => {
        try {
            const { activePollsCol } = await getCollections();
            const now = new Date();

            const expiredPolls = await activePollsCol.find({
                expiresAt: { $lte: now },
                closed: { $ne: true },
                cancelled: { $ne: true },
                closing: { $ne: true }
            }).toArray();

            for (const poll of expiredPolls) {
                try {
                    const claim = await activePollsCol.updateOne(
                        { _id: poll._id, closed: { $ne: true }, closing: { $ne: true } },
                        { $set: { closing: true, closingAt: new Date() } }
                    );
                    if (!claim.modifiedCount) continue;

                    const guild = await client.guilds.fetch(poll.guildId).catch(() => null);
                    if (!guild) {
                        await activePollsCol.updateOne(
                            { _id: poll._id },
                            { $set: { closed: true, closedAt: new Date(), closedBy: 'automáticamente' }, $unset: { closing: '', closingAt: '' } }
                        );
                        continue;
                    }

                    try {
                        await publishPollResults(guild, poll, activePollsCol, 'automáticamente');
                    } catch (publishError) {
                        await activePollsCol.updateOne({ _id: poll._id }, { $unset: { closing: '', closingAt: '' } });
                        throw publishError;
                    }
                } catch (pollErr) {
                    console.error(`Error procesando cierre de encuesta ${poll.messageId}:`, pollErr);
                }
            }
        } catch (error) {
            console.error('❌ Error crítico en el worker de encuestas:', error);
        }
    }, 60 * 1000);

    console.log('📊 [PollSystem] Sistema de encuestas y worker iniciados correctamente.');
}
