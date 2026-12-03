// Dashadmin/draft/draftinteractions.ts
import { Interaction, ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { 
    handleDraftChannelSelect, 
    handleDraftOpenModalButton, 
    handleDraftModalSubmit 
} from './draftactions';

/**
 * Enrutador local del submódulo de Draft
 */
export async function handleDraftInteractions(interaction: Interaction): Promise<boolean> {
    try {
        // Botón Draft del panel de administración: inicia el mismo flujo que /draft
        if (interaction.isButton() && interaction.customId === 'dash_btn_draft') {
            if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                await interaction.reply({ content: '❌ Solo los administradores pueden iniciar el draft.', flags: [MessageFlags.Ephemeral] });
                return true;
            }

            const channelSelectRow = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
                new ChannelSelectMenuBuilder()
                    .setCustomId('draft_select_channel')
                    .setPlaceholder('📂 Selecciona el canal público para el Draft')
                    .addChannelTypes(ChannelType.GuildText)
            );

            await interaction.reply({
                content: '🏁 **Sistema de Draft:** Selecciona el canal de texto donde se publicará el panel oficial del draft:',
                components: [channelSelectRow],
                flags: [MessageFlags.Ephemeral]
            });
            return true;
        }

        // 1. Selección del canal público desde el comando /draft
        if (interaction.isChannelSelectMenu() && interaction.customId === 'draft_select_channel') {
            return await handleDraftChannelSelect(interaction);
        }

        // 2. Botón para abrir el modal de selección de coche
        if (interaction.isButton() && interaction.customId === 'draft_open_modal') {
            return await handleDraftOpenModalButton(interaction);
        }

        // 3. Envío del formulario modal con el número de modelo elegido
        if (interaction.isModalSubmit() && interaction.customId === 'draft_modal_submit') {
            return await handleDraftModalSubmit(interaction);
        }

        return false;
    } catch (error) {
        console.error('❌ Error en el enrutador de Draft:', error);
        return false;
    }
}