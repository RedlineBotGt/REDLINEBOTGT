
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
    MessageFlags
} from 'discord.js';

import { getReactionCollection } from './reactionstorage';
import { buildModalImageAttachments } from '../../handlers/modalImageUpload';

const rrSessions = new Map<string, {
    channelId?: string;
    roleId?: string;
    mentionRoleId?: string;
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
        content: '📋 **Paso 1/4:** Selecciona el canal de texto donde irá publicado el mensaje.',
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
    if (interaction.customId !== 'rr_step_channel' && !isEditChannel) return false;

    const channelId = interaction.values[0];

    if (isEditChannel) {
        const messageId = interaction.customId.replace('rr_edit_channel_', '');
        const edit = rrEditSessions.get(interaction.user.id);
        if (!edit || edit.messageId !== messageId) {
            await interaction.update({ content: '⚠️ La sesión de edición ha caducado. Vuelve a abrir Gestionar.', components: [] });
            return true;
        }
        const roleSelect = new RoleSelectMenuBuilder()
            .setCustomId(`rr_edit_role_${messageId}_${channelId}`)
            .setPlaceholder('Selecciona el rol que se entregará');
        await interaction.update({
            content: '✏️ **Editar Reaction Role · Paso 2/4:** Selecciona el rol que se entregará.',
            components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roleSelect)]
        });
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
        content: '📋 **Paso 2/4:** Selecciona el rol que se asignará al pulsar el botón.',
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

    if (isEditDelivery) {
        const parts = interaction.customId.replace('rr_edit_role_', '').split('_');
        const messageId = parts[0];
        const channelId = parts[1];
        const edit = rrEditSessions.get(interaction.user.id);
        if (!edit || edit.messageId !== messageId) {
            await interaction.update({ content: '⚠️ La sesión de edición ha caducado. Vuelve a abrir Gestionar.', components: [] });
            return true;
        }
        const mentionSelect = new RoleSelectMenuBuilder()
            .setCustomId(`rr_edit_mention_${messageId}_${channelId}_${roleId}`)
            .setPlaceholder('Selecciona el rol que se mencionará en el texto');
        await interaction.update({
            content: '✏️ **Editar Reaction Role · Paso 3/4:** Selecciona el rol que se mencionará.',
            components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(mentionSelect)]
        });
        return true;
    }

    if (isEditMention) {
        const parts = interaction.customId.replace('rr_edit_mention_', '').split('_');
        const [messageId, channelId, deliveryRoleId] = parts;
        const col = await getReactionCollection();
        const config = await col.findOne({ guildId: interaction.guildId, messageId });
        if (!config) {
            await interaction.update({ content: '⚠️ No se encontró el Reaction Role.', components: [] });
            return true;
        }
        const guild = interaction.guild;
        const oldChannel = await guild?.channels.fetch(config.channelId);
        let oldMessage: any = null;
        if (oldChannel?.isTextBased() && 'messages' in oldChannel) {
            try { oldMessage = await oldChannel.messages.fetch(messageId); } catch {}
        }
        const oldButton = oldMessage?.components?.[0]?.components?.[0];
        const oldEmoji = oldButton?.emoji?.id
            ? `<:${oldButton.emoji.name}:${oldButton.emoji.id}>`
            : (oldButton?.emoji?.name || '');
        const oldMentionToken = config.mentionRoleId ? new RegExp(`<@&${config.mentionRoleId}>`, 'g') : null;
        const editableText = oldMentionToken && config.mentionRoleName
            ? config.content.replace(oldMentionToken, `@${config.mentionRoleName}`)
            : config.content;
        const modal = new ModalBuilder()
            .setCustomId(`rr_edit_modal_${messageId}_${channelId}_${deliveryRoleId}_${roleId}`)
            .setTitle('Editar Reaction Role');
        const contentInput = new TextInputBuilder()
            .setCustomId('rr_input_content').setStyle(TextInputStyle.Paragraph)
            .setValue(editableText.slice(0, 2000)).setRequired(true);
        const emojiInput = new TextInputBuilder()
            .setCustomId('rr_input_emoji').setStyle(TextInputStyle.Short)
            .setValue(oldEmoji.slice(0, 100)).setRequired(false);
        const imageUpload = new FileUploadBuilder()
            .setCustomId('rr_input_image').setMinValues(0).setMaxValues(1).setRequired(false);
        modal.addLabelComponents(
            new LabelBuilder().setLabel('Texto del mensaje').setTextInputComponent(contentInput),
            new LabelBuilder().setLabel('Icono / Emoji del botón').setTextInputComponent(emojiInput),
            new LabelBuilder().setLabel('Imagen (opcional)').setDescription('Si subes una imagen nueva, sustituirá a la actual. Si no, se conserva.').setFileUploadComponent(imageUpload)
        );
        await interaction.showModal(modal);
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
            content: '📋 **Paso 3/4:** Selecciona el rol que se mencionará en el mensaje.',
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

    const modal = new ModalBuilder()
        .setCustomId(`rr_step_modal_${selectedChannelId}_${deliveryRoleId}_${mentionRoleId}`)
        .setTitle('Configurar Reaction Role');

    const contentInput = new TextInputBuilder()
        .setCustomId('rr_input_content')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Ej: Si te interesa participar, responde a este mensaje mencionando @Comisario.')
        .setRequired(true);

    const emojiInput = new TextInputBuilder()
        .setCustomId('rr_input_emoji')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Opcional')
        .setRequired(false);

    const imageUpload = new FileUploadBuilder()
        .setCustomId('rr_input_image')
        .setMinValues(0)
        .setMaxValues(1)
        .setRequired(false);

    modal.addLabelComponents(
        new LabelBuilder()
            .setLabel('Texto del mensaje')
            .setTextInputComponent(contentInput),
        new LabelBuilder()
            .setLabel('Icono / Emoji para el botón')
            .setTextInputComponent(emojiInput),
        new LabelBuilder()
            .setLabel('Imagen (opcional)')
            .setDescription('Puedes seleccionar una imagen desde la galería de tu móvil.')
            .setFileUploadComponent(imageUpload)
    );

    await interaction.showModal(modal);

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
    const channelId = isEditModal ? parts[1] : parts[0];
    const roleId = isEditModal ? parts[2] : parts[1];
    const mentionRoleId = isEditModal ? parts[3] : parts[2];

    const messageText = interaction.fields.getTextInputValue(
        'rr_input_content'
    );

    const emoji = interaction.fields.getTextInputValue(
        'rr_input_emoji'
    ).trim();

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
        const mentionRole = await guild.roles.fetch(mentionRoleId);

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

        if (!role || !mentionRole) {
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

        const escapedRoleName = mentionRole.name.replace(
            /[.*+?^${}()|[\]\\]/g,
            '\\$&'
        );

        const roleMentionPattern = new RegExp(
            `@${escapedRoleName}(?![\\w-])`,
            'gi'
        );

        const finalMessageText = messageText.replace(
            roleMentionPattern,
            `<@&${mentionRole.id}>`
        );

        const button = new ButtonBuilder()
            .setCustomId(customButtonId)
            .setLabel('GTCUP3')
            .setStyle(ButtonStyle.Primary);

        if (emoji) {
            button.setEmoji(emoji);
        }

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
                    allowedMentions: { roles: [mentionRole.id], parse: [] }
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
                    allowedMentions: { roles: [mentionRole.id], parse: [] }
                });
                await previousMessage.delete();
            }

            await col.updateOne({ guildId: guild.id, messageId }, { $set: {
                channelId: targetChannel.id, channelName: targetChannel.name, messageId: message.id,
                buttonId: customButtonId, roleId: role.id, roleName: role.name,
                mentionRoleId: mentionRole.id, mentionRoleName: mentionRole.name,
                content: finalMessageText, updatedAt: new Date()
            }});
            rrEditSessions.delete(interaction.user.id);
        } else {
            message = await targetChannel.send({
                content: finalMessageText, components: [actionRow], files: imageAttachments,
                allowedMentions: { roles: [mentionRole.id], parse: [] }
            });
            await col.insertOne({
                guildId: guild.id, channelId: targetChannel.id, channelName: targetChannel.name,
                messageId: message.id, buttonId: customButtonId, roleId: role.id, roleName: role.name,
                mentionRoleId: mentionRole.id, mentionRoleName: mentionRole.name,
                content: finalMessageText, createdAt: new Date()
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
        .setCustomId(`rr_edit_channel_${messageId}`)
        .setPlaceholder('Selecciona el canal donde se publicará')
        .addChannelTypes(ChannelType.GuildText);
    await interaction.update({
        content: '✏️ **Editar Reaction Role · Paso 1/4:** Selecciona el canal de publicación.',
        components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelect)]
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

        if (member.roles.cache.has(config.roleId)) {

            await member.roles.remove(config.roleId);

            await interaction.editReply({
                content: `❌ Se te ha **retirado** el rol **${role.name}**.`
            });

        } else {

            await member.roles.add(config.roleId, `Reaction Role · Canal ID: ${interaction.channelId}`);

            await interaction.editReply({
                content: `✅ ¡Se te ha **asignado** el rol **${role.name}** correctamente!`
            });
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
