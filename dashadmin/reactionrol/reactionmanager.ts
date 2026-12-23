
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelSelectMenuBuilder,
    RoleSelectMenuBuilder,
    FileUploadBuilder,
    LabelBuilder,
    StringSelectMenuBuilder,
    ChannelType,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ButtonInteraction,
    StringSelectMenuInteraction,
    ChannelSelectMenuInteraction,
    RoleSelectMenuInteraction,
    ModalSubmitInteraction,
    MessageFlags,
    EmbedBuilder
} from 'discord.js';

import { getReactionCollection } from './reactionstorage';
import { buildModalImageAttachments } from '../../handlers/modalImageUpload';

const rrSessions = new Map<string, {
    channelId?: string;
    roleId?: string;
    mentionRoleId?: string;
    avisoChannelId?: string;
}>();

const rrEditSessions = new Map<string, {
    messageId: string;
    originalChannelId: string;
}>();

// =====================================================
// 1. BOTÓN PRINCIPAL DEL DASHBOARD
// =====================================================

export async function handleDashRrButton(
    interaction: ButtonInteraction
): Promise<boolean> {

    if (interaction.customId !== 'rr_btn_create') return false;

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId('rr_flow_create')
            .setLabel('Crear Reaction Role')
            .setStyle(ButtonStyle.Success)
            .setEmoji('➕'),

        new ButtonBuilder()
            .setCustomId('rr_flow_manage')
            .setLabel('Gestionar / Ver Existentes')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('📂')
    );

    await interaction.reply({
        content: '🎭 **Sistema de Reaction Roles**\n¿Qué deseas hacer?',
        components: [row],
        flags: [MessageFlags.Ephemeral]
    });

    return true;
}

// =====================================================
// 2. CREAR: SELECCIONAR CANAL
// =====================================================

export async function handleRrStartCreate(
    interaction: ButtonInteraction
): Promise<boolean> {

    if (interaction.customId !== 'rr_flow_create') return false;

    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('rr_step_channel')
        .setPlaceholder('Selecciona el canal donde se publicará')
        .addChannelTypes(ChannelType.GuildText);

    const row = new ActionRowBuilder<ChannelSelectMenuBuilder>()
        .addComponents(channelSelect);

    await interaction.update({
        content: '📋 **Paso 1/5:** Selecciona el canal de texto donde irá publicado el mensaje.',
        components: [row]
    });

    return true;
}

// =====================================================
// 3. GESTIONAR PANELES EXISTENTES
// =====================================================

export async function handleRrManage(
    interaction: ButtonInteraction
): Promise<boolean> {

    if (interaction.customId !== 'rr_flow_manage') return false;

    const col = await getReactionCollection();

    const configs = await col.find({
        guildId: interaction.guildId
    }).toArray();

    if (configs.length === 0) {
        await interaction.update({
            content: '📂 No hay paneles de Reaction Roles activos en este servidor.',
            components: []
        });

        return true;
    }

    const selectMenu = new StringSelectMenuBuilder()
        .setCustomId('rr_select_existing_message')
        .setPlaceholder('Selecciona el Reaction Role que quieres gestionar...');

    for (const cfg of configs.slice(0, 25)) {

        const channelName = cfg.channelName || 'Canal sin nombre';

        const roleName = cfg.roleName || 'Rol';

        const label = `${channelName} | ${roleName}`.substring(0, 100);

        selectMenu.addOptions({
            label,
            description: cfg.content
                ? cfg.content.substring(0, 100)
                : 'Sin texto',
            value: cfg.messageId
        });
    }

    const row = new ActionRowBuilder<StringSelectMenuBuilder>()
        .addComponents(selectMenu);

    await interaction.update({
        content: '📂 **Gestionar Reaction Roles:** Selecciona el panel que quieres editar o eliminar:',
        components: [row]
    });

    return true;
}

// =====================================================
// 4. SELECCIONAR CANAL
// =====================================================

export async function handleRrChannelSelect(
    interaction: ChannelSelectMenuInteraction
): Promise<boolean> {

    const isEditChannel = interaction.customId.startsWith('rr_edit_channel_');
    const isAvisoChannel = interaction.customId === 'rr_step_aviso_channel';
    const isEditAvisoChannel = interaction.customId.startsWith('rr_edit_aviso_');
    if (interaction.customId !== 'rr_step_channel' && !isEditChannel && !isAvisoChannel && !isEditAvisoChannel) return false;

    const channelId = interaction.values[0];

    if (isEditAvisoChannel) {
        const messageId = interaction.customId.replace('rr_edit_aviso_', '');
        const col = await getReactionCollection();
        const config = await col.findOne({ guildId: interaction.guildId, messageId });
        const channel = await interaction.guild?.channels.fetch(channelId);
        if (!config || !channel?.isTextBased() || !('send' in channel)) {
            await interaction.update({ content: '❌ No se encontró el Reaction Role o el canal no es válido.', components: [] });
            return true;
        }
        await col.updateOne({ guildId: interaction.guildId, messageId }, { $set: { avisoChannelId: channel.id, avisoChannelName: channel.name, updatedAt: new Date() } });
        await interaction.update({ content: '✅ Canal de avisos actualizado. El resto de la configuración se mantiene.', components: [] });
        return true;
    }

    if (isAvisoChannel) {
        const session = rrSessions.get(interaction.user.id);
        if (!session?.channelId || !session.roleId || !session.mentionRoleId) {
            await interaction.update({ content: '❌ Se ha perdido la configuración. Inicia de nuevo la creación.', components: [] });
            return true;
        }
        session.avisoChannelId = channelId;
        rrSessions.set(interaction.user.id, session);
        const modal = new ModalBuilder()
            .setCustomId(`rr_step_modal_${session.channelId}_${session.roleId}_${session.mentionRoleId}_${channelId}`)
            .setTitle('Configurar Reaction Role');
        const contentInput = new TextInputBuilder().setCustomId('rr_input_content').setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Ej: Si te interesa participar, responde a este mensaje mencionando @Comisario.').setRequired(true);
        const buttonLabelInput = new TextInputBuilder().setCustomId('rr_input_button_label').setStyle(TextInputStyle.Short)
            .setPlaceholder('GTCUP3').setMaxLength(80).setRequired(false);
        const emojiInput = new TextInputBuilder().setCustomId('rr_input_emoji').setStyle(TextInputStyle.Short)
            .setPlaceholder('Opcional').setRequired(false);
        const imageUpload = new FileUploadBuilder().setCustomId('rr_input_image').setMinValues(0).setMaxValues(1).setRequired(false);
        modal.addLabelComponents(
            new LabelBuilder().setLabel('Texto del mensaje').setTextInputComponent(contentInput),
            new LabelBuilder().setLabel('Nombre del botón (opcional)').setTextInputComponent(buttonLabelInput),
            new LabelBuilder().setLabel('Icono / Emoji para el botón').setTextInputComponent(emojiInput),
            new LabelBuilder().setLabel('Imagen (opcional)').setDescription('Puedes seleccionar una imagen desde la galería de tu móvil.').setFileUploadComponent(imageUpload)
        );
        await interaction.showModal(modal);
        return true;
    }

    if (isEditChannel) {
        const messageId = interaction.customId.replace('rr_edit_channel_', '');
        const col = await getReactionCollection();
        const config = await col.findOne({ guildId: interaction.guildId, messageId });
        if (!config) {
            await interaction.update({ content: '⚠️ No se encontró el Reaction Role.', components: [] });
            return true;
        }
        const guild = interaction.guild;
        const oldChannel = await guild?.channels.fetch(config.channelId);
        const newChannel = await guild?.channels.fetch(channelId);
        if (!newChannel?.isTextBased() || !('send' in newChannel)) {
            await interaction.update({ content: '❌ El canal seleccionado no es válido.', components: [] });
            return true;
        }
        if (oldChannel?.id === newChannel.id) {
            await interaction.update({ content: 'ℹ️ El Reaction Role ya está en ese canal. No se ha cambiado nada.', components: [] });
            return true;
        }
        let oldMessage: any = null;
        if (oldChannel?.isTextBased() && 'messages' in oldChannel) {
            oldMessage = await oldChannel.messages.fetch(messageId).catch(() => null);
        }
        if (!oldMessage) {
            await interaction.update({ content: '❌ No se encontró el mensaje original; no se ha modificado la configuración.', components: [] });
            return true;
        }
        const files = await buildModalImageAttachments(Array.from(oldMessage.attachments.values()));
        const moved = await newChannel.send({
            content: oldMessage.content,
            components: oldMessage.components,
            files,
            allowedMentions: { parse: [], roles: config.mentionRoleId ? [config.mentionRoleId] : [] }
        });
        await col.updateOne({ guildId: interaction.guildId, messageId }, { $set: {
            channelId: newChannel.id,
            channelName: newChannel.name,
            messageId: moved.id,
            updatedAt: new Date()
        }});
        await oldMessage.delete().catch(() => {});
        rrEditSessions.delete(interaction.user.id);
        await interaction.update({ content: '✅ Reaction Role trasladado a <#' + newChannel.id + '>. La configuración y el botón se han conservado.', components: [] });
        return true;
    }

    rrSessions.set(interaction.user.id, {
        channelId
    });

    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId(`rr_step_role_${channelId}`)
        .setPlaceholder('Selecciona el rol que se entregará');

    const row = new ActionRowBuilder<RoleSelectMenuBuilder>()
        .addComponents(roleSelect);

    await interaction.update({
        content: '📋 **Paso 2/5:** Selecciona el rol que se asignará al pulsar el botón.',
        components: [row]
    });

    return true;
}

// =====================================================
// 5. SELECCIONAR ROL Y ABRIR FORMULARIO
// =====================================================

export async function handleRrRoleSelect(
    interaction: RoleSelectMenuInteraction
): Promise<boolean> {

    const isEditDelivery = interaction.customId.startsWith('rr_edit_role_');
    const isEditMention = interaction.customId.startsWith('rr_edit_mention_');
    const isMentionRoleSelect = interaction.customId.startsWith('rr_step_mention_role_');
    const isDeliveryRoleSelect = interaction.customId.startsWith('rr_step_role_');

    if (!isMentionRoleSelect && !isDeliveryRoleSelect && !isEditDelivery && !isEditMention) return false;

    const roleId = interaction.values[0];

    if (isEditDelivery || isEditMention) {
        const messageId = interaction.customId.replace(isEditDelivery ? 'rr_edit_role_' : 'rr_edit_mention_', '');
        const col = await getReactionCollection();
        const config = await col.findOne({ guildId: interaction.guildId, messageId });
        if (!config) {
            await interaction.update({ content: '⚠️ No se encontró el Reaction Role.', components: [] });
            return true;
        }
        const guild = interaction.guild;
        const channel = await guild?.channels.fetch(config.channelId);
        const message = channel?.isTextBased() && 'messages' in channel
            ? await channel.messages.fetch(messageId).catch(() => null)
            : null;
        if (!message) {
            await interaction.update({ content: '❌ No se encontró el mensaje original.', components: [] });
            return true;
        }

        if (isEditDelivery) {
            const newRole = await guild?.roles.fetch(roleId);
            if (!newRole) {
                await interaction.update({ content: '❌ No se encontró el rol seleccionado.', components: [] });
                return true;
            }
            const oldButton = message.components?.[0]?.components?.[0];
            const buttonId = config.buttonId || oldButton?.customId;
            const button = new ButtonBuilder()
                .setCustomId(buttonId)
                .setLabel(oldButton?.label || 'GTCUP3')
                .setStyle(ButtonStyle.Primary);
            if (oldButton?.emoji) button.setEmoji(oldButton.emoji);
            await message.edit({ components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] });
            await col.updateOne({ guildId: interaction.guildId, messageId }, { $set: {
                roleId: newRole.id, roleName: newRole.name, updatedAt: new Date()
            }});
            await interaction.update({ content: '✅ Rol que se entrega actualizado. El resto de la configuración no ha cambiado.', components: [] });
            return true;
        }

        const newMentionRole = interaction.values?.[0]
            ? await guild?.roles.fetch(interaction.values[0])
            : null;
        const oldMentionId = config.mentionRoleId;
        const oldMentionName = config.mentionRoleName || 'rol';
        let updatedContent = config.content || message.content || '';
        if (oldMentionId) updatedContent = updatedContent.replace(new RegExp('<@&' + oldMentionId + '>', 'g'), newMentionRole ? '<@&' + newMentionRole.id + '>' : '@' + oldMentionName);
        if (newMentionRole) {
            const escaped = newMentionRole.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            updatedContent = updatedContent.replace(new RegExp('@' + escaped + '(?![\\w-])', 'gi'), '<@&' + newMentionRole.id + '>');
        }
        await message.edit({
            content: updatedContent,
            allowedMentions: { parse: [], roles: newMentionRole ? [newMentionRole.id] : [] }
        });
        await col.updateOne({ guildId: interaction.guildId, messageId }, { $set: {
            mentionRoleId: newMentionRole?.id || null,
            mentionRoleName: newMentionRole?.name || null,
            content: updatedContent,
            updatedAt: new Date()
        }});
        await interaction.update({ content: newMentionRole
            ? '✅ Rol que se menciona actualizado. Los demás campos se mantienen.'
            : '✅ Se ha quitado el rol mencionado. Los demás campos se mantienen.',
            components: []
        });
        return true;
    }

    const session = rrSessions.get(interaction.user.id) || {};

    if (isDeliveryRoleSelect) {
        const channelId = interaction.customId.replace('rr_step_role_', '');
        session.channelId = channelId;
        session.roleId = roleId;
        rrSessions.set(interaction.user.id, session);

        const mentionRoleSelect = new RoleSelectMenuBuilder()
            .setCustomId(`rr_step_mention_role_${channelId}_${roleId}`)
            .setPlaceholder('Selecciona el rol que se mencionará en el texto');

        const row = new ActionRowBuilder<RoleSelectMenuBuilder>()
            .addComponents(mentionRoleSelect);

        await interaction.update({
            content: '📋 **Paso 3/5:** Selecciona el rol que se mencionará en el mensaje.',
            components: [row]
        });
        return true;
    }

    const parts = interaction.customId.replace('rr_step_mention_role_', '').split('_');
    const selectedChannelId = parts[0];
    const deliveryRoleId = parts[1];
    const mentionRoleId = roleId;

    session.channelId = selectedChannelId;
    session.roleId = deliveryRoleId;
    session.mentionRoleId = mentionRoleId;
    rrSessions.set(interaction.user.id, session);

    session.channelId = selectedChannelId;
    session.roleId = deliveryRoleId;
    session.mentionRoleId = mentionRoleId;
    rrSessions.set(interaction.user.id, session);
    const avisoSelect = new ChannelSelectMenuBuilder()
        .setCustomId('rr_step_aviso_channel')
        .setPlaceholder('Selecciona el canal donde se enviarán los avisos')
        .addChannelTypes(ChannelType.GuildText);
    await interaction.update({
        content: '📋 **Paso 4/5:** Selecciona el canal donde se avisará cada vez que alguien obtenga o retire el rol.',
        components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(avisoSelect)]
    });
    return true;
}

// =====================================================
// 6. PUBLICAR MENSAJE
// =====================================================

export async function handleRrContentSubmit(
    interaction: ModalSubmitInteraction
): Promise<boolean> {

    const isEditModal = interaction.customId.startsWith('rr_edit_modal_');
    if (!interaction.customId.startsWith('rr_step_modal_') && !isEditModal) return false;

    await interaction.deferReply({
        flags: [MessageFlags.Ephemeral]
    });

    const parts = interaction.customId
        .replace(isEditModal ? 'rr_edit_modal_' : 'rr_step_modal_', '')
        .split('_');

    const messageId = isEditModal ? parts[0] : undefined;
    const col = await getReactionCollection();
    const existingConfig = isEditModal
        ? await col.findOne({ guildId: interaction.guildId, messageId })
        : null;
    if (isEditModal && !existingConfig) {
        await interaction.editReply({ content: '⚠️ Ese Reaction Role ya no existe.' });
        return true;
    }
    const channelId = isEditModal ? existingConfig.channelId : parts[0];
    const roleId = isEditModal ? existingConfig.roleId : parts[1];
    const mentionRoleId = isEditModal ? existingConfig.mentionRoleId : parts[2];
    const avisoChannelId = isEditModal ? existingConfig.avisoChannelId : parts[3];

    const submittedText = interaction.fields.getTextInputValue('rr_input_content').trim();
    const messageText = isEditModal && !submittedText ? existingConfig.content : submittedText;
    const emoji = interaction.fields.getTextInputValue('rr_input_emoji').trim();
    const submittedButtonLabel = interaction.fields.getTextInputValue('rr_input_button_label').trim();

    const uploadedImages = Array.from(
        interaction.fields.getUploadedFiles('rr_input_image')?.values() ?? []
    );

    const guild = interaction.guild;

    if (!guild) {
        await interaction.editReply({
            content: '❌ Acción no válida fuera de un servidor.'
        });

        return true;
    }

    try {

        const targetChannel = await guild.channels.fetch(channelId);

        const role = await guild.roles.fetch(roleId);
        const mentionRole = mentionRoleId ? await guild.roles.fetch(mentionRoleId) : null;
        const avisoChannel = avisoChannelId ? await guild.channels.fetch(avisoChannelId) : null;

        if (
            !targetChannel ||
            !targetChannel.isTextBased() ||
            !('send' in targetChannel)
        ) {
            await interaction.editReply({
                content: '❌ El canal seleccionado no es válido o ya no existe.'
            });

            return true;
        }

        if (!role || (mentionRoleId && !mentionRole) || (!isEditModal && (!avisoChannel || !avisoChannel.isTextBased() || !('send' in avisoChannel)))) {
            await interaction.editReply({
                content: '❌ El rol de entrega o el rol que se menciona ya no existe en este servidor.'
            });
            return true;
        }

        const col = await getReactionCollection();

        const customButtonId = isEditModal
            ? (await col.findOne({ guildId: guild.id, messageId }))?.buttonId || `rr_action_role_${roleId}_${Date.now()}`
            : `rr_action_role_${roleId}_${Date.now()}`;

        // Convertir las menciones escritas como @Nombre
        // en menciones reales de Discord.

        const escapedRoleName = mentionRole?.name?.replace(
            /[.*+?^${}()|[\]\\]/g,
            '\\$&'
        );

        const roleMentionPattern = mentionRole ? new RegExp(
            `@${escapedRoleName}(?![\\w-])`,
            'gi'
        ) : null;

        const finalMessageText = roleMentionPattern && mentionRole
            ? messageText.replace(roleMentionPattern, `<@&${mentionRole.id}>`)
            : messageText;

        let oldButton: any = null;
        if (isEditModal) {
            const oldChannelForButton = await guild.channels.fetch(existingConfig.channelId);
            const oldMessageForButton = oldChannelForButton?.isTextBased() && 'messages' in oldChannelForButton
                ? await oldChannelForButton.messages.fetch(messageId!).catch(() => null) : null;
            oldButton = oldMessageForButton?.components?.[0]?.components?.[0] || null;
        }
        const buttonLabel = (submittedButtonLabel || oldButton?.label || 'GTCUP3').slice(0, 80);
        const button = new ButtonBuilder()
            .setCustomId(customButtonId)
            .setLabel(buttonLabel)
            .setStyle(ButtonStyle.Primary);

        if (emoji) button.setEmoji(emoji);
        else if (oldButton?.emoji) button.setEmoji(oldButton.emoji);

        const actionRow = new ActionRowBuilder<ButtonBuilder>()
            .addComponents(button);

        // No se añade ninguna mención automática al principio.
        // Solo se permiten menciones del rol seleccionado.

        const imageAttachments = await buildModalImageAttachments(uploadedImages);

        let message: any;
        if (isEditModal) {
            const existingConfig = await col.findOne({ guildId: guild.id, messageId });
            if (!existingConfig) throw new Error('El Reaction Role que se intenta editar ya no existe.');
            const previousChannel = await guild.channels.fetch(existingConfig.channelId);
            let previousMessage: any = null;
            if (previousChannel?.isTextBased() && 'messages' in previousChannel) {
                previousMessage = await previousChannel.messages.fetch(messageId!);
            }
            if (!previousMessage) throw new Error('No se pudo encontrar el mensaje original.');

            if (previousChannel.id === targetChannel.id) {
                const editOptions: any = {
                    content: finalMessageText,
                    components: [actionRow],
                    allowedMentions: { roles: mentionRole ? [mentionRole.id] : [], parse: [] }
                };
                if (uploadedImages.length > 0) {
                    editOptions.attachments = [];
                    editOptions.files = imageAttachments;
                } else {
                    editOptions.attachments = previousMessage.attachments.map((a: any) => ({ id: a.id, filename: a.name }));
                }
                message = await previousMessage.edit(editOptions);
            } else {
                const filesToMove = uploadedImages.length
                    ? imageAttachments
                    : await buildModalImageAttachments(Array.from(previousMessage.attachments.values()));
                message = await targetChannel.send({
                    content: finalMessageText, components: [actionRow], files: filesToMove,
                    allowedMentions: { roles: mentionRole ? [mentionRole.id] : [], parse: [] }
                });
                await previousMessage.delete();
            }

            await col.updateOne({ guildId: guild.id, messageId }, { $set: {
                channelId: targetChannel.id, channelName: targetChannel.name, messageId: message.id,
                buttonId: customButtonId, roleId: role.id, roleName: role.name,
                mentionRoleId: mentionRole?.id || null, mentionRoleName: mentionRole?.name || null,
                avisoChannelId: avisoChannelId || existingConfig.avisoChannelId || null,
                avisoChannelName: avisoChannel?.name || existingConfig.avisoChannelName || null,
                content: finalMessageText, buttonLabel, updatedAt: new Date()
            }});
            rrEditSessions.delete(interaction.user.id);
        } else {
            message = await targetChannel.send({
                content: finalMessageText, components: [actionRow], files: imageAttachments,
                allowedMentions: { roles: mentionRole ? [mentionRole.id] : [], parse: [] }
            });
            await col.insertOne({
                guildId: guild.id, channelId: targetChannel.id, channelName: targetChannel.name,
                messageId: message.id, buttonId: customButtonId, roleId: role.id, roleName: role.name,
                mentionRoleId: mentionRole?.id || null, mentionRoleName: mentionRole?.name || null,
                avisoChannelId,
                avisoChannelName: avisoChannel?.name || null,
                content: finalMessageText, buttonLabel, createdAt: new Date()
            });
        }

        rrSessions.delete(interaction.user.id);

        await interaction.editReply({
            content: isEditModal
                ? `✅ Reaction Role actualizado correctamente en **#${targetChannel.name}**.`
                : `✅ ¡Reaction Role creado y publicado correctamente en **#${targetChannel.name}**!`
        });

    } catch (error) {

        console.error(
            '❌ Error al crear reaction role:',
            error
        );

        await interaction.editReply({
            content: '❌ Ocurrió un error al crear el Reaction Role. Comprueba los permisos del bot.'
        });
    }

    return true;
}

// =====================================================
// 7. ELIMINAR CONFIGURACIÓN EXISTENTE
// =====================================================

export async function handleRrExistingSelect(
    interaction: StringSelectMenuInteraction
): Promise<boolean> {

    if (interaction.customId !== 'rr_select_existing_message') {
        return false;
    }

    const messageId = interaction.values[0];
    const col = await getReactionCollection();
    const config = await col.findOne({ guildId: interaction.guildId, messageId });

    if (!config) {
        await interaction.update({ content: '⚠️ No se encontró la configuración de ese Reaction Role.', components: [] });
        return true;
    }

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`rr_manage_edit_${messageId}`).setLabel('Editar').setStyle(ButtonStyle.Primary).setEmoji('✏️'),
        new ButtonBuilder().setCustomId(`rr_manage_delete_${messageId}`).setLabel('Eliminar').setStyle(ButtonStyle.Danger).setEmoji('🗑️')
    );

    await interaction.update({
        content: `🎭 **${config.channelName || 'Canal'} | ${config.roleName || 'Rol'}**\\n¿Qué quieres hacer con este Reaction Role?`,
        components: [row]
    });
    return true;
}

// =====================================================
// 8. EDITAR / ELIMINAR PANELES EXISTENTES
// =====================================================

export async function handleRrManageAction(interaction: ButtonInteraction): Promise<boolean> {
    const contentEditMatch = /^rr_edit_content_(.+)$/.exec(interaction.customId);
    const imageRemoveMatch = /^rr_edit_image_remove_(.+)$/.exec(interaction.customId);
    const emojiRemoveMatch = /^rr_edit_emoji_remove_(.+)$/.exec(interaction.customId);
    if (contentEditMatch || imageRemoveMatch || emojiRemoveMatch) {
        const messageId = (contentEditMatch || imageRemoveMatch || emojiRemoveMatch)![1];
        const col = await getReactionCollection();
        const config = await col.findOne({ guildId: interaction.guildId, messageId });
        if (!config) {
            await interaction.update({ content: '⚠️ Ese Reaction Role ya no existe.', components: [] });
            return true;
        }
        const channel = await interaction.guild?.channels.fetch(config.channelId);
        const message = channel?.isTextBased() && 'messages' in channel
            ? await channel.messages.fetch(messageId).catch(() => null)
            : null;
        if (!message) {
            await interaction.update({ content: '❌ No se encontró el mensaje original.', components: [] });
            return true;
        }
        if (imageRemoveMatch) {
            await message.edit({ attachments: [] });
            await interaction.update({ content: '✅ Imagen eliminada. El resto de la configuración se mantiene.', components: [] });
            return true;
        }
        if (emojiRemoveMatch) {
            const oldButton = message.components?.[0]?.components?.[0];
            const button = new ButtonBuilder()
                .setCustomId(config.buttonId || oldButton?.customId)
                .setLabel(oldButton?.label || 'GTCUP3')
                .setStyle(ButtonStyle.Primary);
            await message.edit({ components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] });
            await interaction.update({ content: '✅ Emoji eliminado. El resto de la configuración se mantiene.', components: [] });
            return true;
        }
        const oldButton = message.components?.[0]?.components?.[0];
        const oldEmoji = oldButton?.emoji?.id
            ? '<:' + oldButton.emoji.name + ':' + oldButton.emoji.id + '>'
            : (oldButton?.emoji?.name || '');
        const oldMentionToken = config.mentionRoleId
            ? new RegExp('<@&' + config.mentionRoleId + '>', 'g')
            : null;
        const editableText = oldMentionToken && config.mentionRoleName
            ? (config.content || message.content).replace(oldMentionToken, '@' + config.mentionRoleName)
            : (config.content || message.content);
        const modal = new ModalBuilder()
            .setCustomId('rr_edit_modal_' + messageId)
            .setTitle('Editar contenido');
        const contentInput = new TextInputBuilder().setCustomId('rr_input_content')
            .setStyle(TextInputStyle.Paragraph).setValue(editableText.slice(0, 2000)).setRequired(false);
        const buttonLabelInput = new TextInputBuilder().setCustomId('rr_input_button_label')
            .setStyle(TextInputStyle.Short).setValue((oldButton?.label || 'GTCUP3').slice(0, 80)).setMaxLength(80).setRequired(false);
        const emojiInput = new TextInputBuilder().setCustomId('rr_input_emoji')
            .setStyle(TextInputStyle.Short).setValue(oldEmoji.slice(0, 100)).setRequired(false);
        const imageUpload = new FileUploadBuilder().setCustomId('rr_input_image')
            .setMinValues(0).setMaxValues(1).setRequired(false);
        modal.addLabelComponents(
            new LabelBuilder().setLabel('Texto (vacío = conservar)').setTextInputComponent(contentInput),
            new LabelBuilder().setLabel('Nombre del botón (máx. 80)').setTextInputComponent(buttonLabelInput),
            new LabelBuilder().setLabel('Emoji del botón (vacío = conservar)').setTextInputComponent(emojiInput),
            new LabelBuilder().setLabel('Nueva imagen (opcional)').setDescription('Si no adjuntas una imagen, se conserva la actual.').setFileUploadComponent(imageUpload)
        );
        await interaction.showModal(modal);
        return true;
    }
    if (!interaction.customId.startsWith('rr_manage_edit_') && !interaction.customId.startsWith('rr_manage_delete_')) return false;

    const isEdit = interaction.customId.startsWith('rr_manage_edit_');
    const messageId = interaction.customId.replace(isEdit ? 'rr_manage_edit_' : 'rr_manage_delete_', '');
    const col = await getReactionCollection();
    const config = await col.findOne({ guildId: interaction.guildId, messageId });

    if (!config) {
        await interaction.update({ content: '⚠️ Ese Reaction Role ya no existe.', components: [] });
        return true;
    }

    if (!isEdit) {
        try {
            const channel = await interaction.guild?.channels.fetch(config.channelId);
            if (channel?.isTextBased() && 'messages' in channel) {
                const message = await channel.messages.fetch(config.messageId);
                await message.delete();
            }
        } catch (error: any) {
            if (error?.code !== 10008 && error?.code !== 10003) {
                console.error('Error al borrar mensaje Reaction Role:', error);
                await interaction.update({ content: '❌ No se pudo borrar el mensaje. Comprueba los permisos del bot; la configuración se ha conservado.', components: [] });
                return true;
            }
        }

        await col.deleteOne({ guildId: interaction.guildId, messageId });
        await interaction.update({ content: '🗑️ Reaction Role eliminado: se ha borrado el mensaje de Discord y su configuración.', components: [] });
        return true;
    }

    rrEditSessions.set(interaction.user.id, { messageId, originalChannelId: config.channelId });
    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('rr_edit_channel_' + messageId)
        .setPlaceholder('Cambiar canal de publicación...')
        .addChannelTypes(ChannelType.GuildText);
    const deliveryRoleSelect = new RoleSelectMenuBuilder()
        .setCustomId('rr_edit_role_' + messageId)
        .setPlaceholder('Cambiar rol que se entrega...');
    const avisoChannelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('rr_edit_aviso_' + messageId)
        .setPlaceholder('Cambiar canal de envío de avisos...')
        .addChannelTypes(ChannelType.GuildText);
    const mentionRoleSelect = new RoleSelectMenuBuilder()
        .setCustomId('rr_edit_mention_' + messageId)
        .setPlaceholder('Cambiar rol que se menciona (opcional)...')
        .setMinValues(0)
        .setMaxValues(1);
    const editButtons = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('rr_edit_content_' + messageId).setLabel('Editar texto, emoji e imagen').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('rr_edit_image_remove_' + messageId).setLabel('Quitar imagen').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rr_edit_emoji_remove_' + messageId).setLabel('Quitar emoji').setStyle(ButtonStyle.Secondary)
    );
    await interaction.update({
        content: '✏️ **Editar Reaction Role**\\nPuedes modificar cada campo por separado. Los campos que no cambies se conservarán. Si cambias el canal, el mensaje se trasladará y el anterior se eliminará.',
        components: [
            new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelect),
            new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(deliveryRoleSelect),
            new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(mentionRoleSelect),
            new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(avisoChannelSelect),
            editButtons
        ]
    });
    return true;
}

// =====================================================
// 8. ASIGNAR O RETIRAR ROL
// =====================================================

export async function handleRrRoleAction(
    interaction: ButtonInteraction
): Promise<boolean> {

    if (!interaction.customId.startsWith('rr_action_role_')) {
        return false;
    }

    // Buscar la configuración exacta del botón.
    // No hay fallback por roleId: cada botón es independiente.

    const col = await getReactionCollection();

    const config = await col.findOne({
        guildId: interaction.guildId,
        messageId: interaction.message.id,
        buttonId: interaction.customId
    });

    // Si se eliminó la configuración, el botón queda bloqueado.

    if (!config) {

        await interaction.reply({
            content: '⚠️ Este botón ya no está activo. Su configuración ha sido eliminada.',
            flags: [MessageFlags.Ephemeral]
        });

        return true;
    }

    await interaction.deferReply({
        flags: [MessageFlags.Ephemeral]
    });

    try {

        const guild = interaction.guild;

        if (!guild) {
            await interaction.editReply({
                content: '❌ Acción no válida fuera de un servidor.'
            });

            return true;
        }

        const member = await guild.members.fetch(
            interaction.user.id
        );

        const role = await guild.roles.fetch(config.roleId);

        if (!role) {
            await interaction.editReply({
                content: '❌ El rol configurado ya no existe en este servidor.'
            });

            return true;
        }

        const botMember = guild.members.me;

        if (
            botMember &&
            role.position >= botMember.roles.highest.position
        ) {
            await interaction.editReply({
                content: '❌ No tengo permisos suficientes para gestionar este rol. Está por encima de mi rol más alto.'
            });

            return true;
        }

        let action: 'asignado' | 'retirado';
        if (member.roles.cache.has(config.roleId)) {
            await member.roles.remove(config.roleId);
            action = 'retirado';
            await interaction.editReply({ content: `❌ Se te ha **retirado** el rol **${role.name}**.` });
        } else {
            await member.roles.add(config.roleId, `Reaction Role · Canal ID: ${interaction.channelId}`);
            action = 'asignado';
            await interaction.editReply({ content: `✅ ¡Se te ha **asignado** el rol **${role.name}** correctamente!` });
        }
        const normalizedRoleName = role.name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '');
        const noticeChannelId = normalizedRoleName.includes('preinscripciont3')
            ? '1578174118602473533'
            : config.avisoChannelId;

        if (noticeChannelId) {
            try {
                const avisoChannel = await guild.channels.fetch(noticeChannelId).catch(() => null);
                if (avisoChannel?.isTextBased() && 'send' in avisoChannel) {
                    await avisoChannel.send({
                        embeds: [new EmbedBuilder()
                            .setColor(action === 'asignado' ? 0x00AA00 : 0xCC3333)
                            .setTitle(action === 'asignado' ? '🎭 Rol asignado' : '🎭 Rol retirado')
                            .setDescription(`👤 **Usuario:** ${interaction.user.username}\n🏷️ **Rol:** ${role.name}\n📍 **Canal:** #${config.channelName || 'canal'}`)
                            .setTimestamp()]
                    });
                }
            } catch (noticeError) {
                console.error('No se pudo enviar el aviso del Reaction Role:', noticeError);
            }
        }

    } catch (error) {

        console.error(
            '❌ Error al gestionar rol por botón:',
            error
        );

        await interaction.editReply({
            content: '❌ Ocurrió un error al intentar asignar o quitar el rol.'
        });
    }

    return true;
}
