
import { Interaction, Client } from 'discord.js';

import { handleDashAdminInteractions } from './dashadmin/interactiondashadmin';
import { handleSheetsInteraction } from './dashsheet/sheetsInteraction';
import { handleDadoModalSubmit } from './commands/dado';
import { handleAvisosInteractions } from './dashadmin/avisos/interactionavisos';
import { handlePQ2Interactions } from './dashsheet/PQ2/interactionPQ2';
import { handleEloSelectMenu, handleEloPublishButton } from './commands/elo';
import { handlePQEspecialInteraction } from './commands/pqEspecial';

export async function handleGlobalInteraction(
    interaction: Interaction,
    client: Client & { commands?: Map<string, any> }
) {
    try {
        // 1. Manejo de Comandos Slash generales o de PQ2
        if (interaction.isChatInputCommand()) {
            const handledByPQ2 = await handlePQ2Interactions(interaction);
            if (handledByPQ2) return;

            const command = client.commands?.get(interaction.commandName);

            if (!command) {
                console.warn(
                    `⚠ Comando no encontrado en la colección: ${interaction.commandName}`
                );

                if (interaction.isRepliable()) {
                    await interaction.reply({
                        content: '❌ Este comando no está disponible o no ha sido cargado.',
                        ephemeral: true
                    });
                }

                return;
            }

            await command.execute(interaction);
            return;
        }

        // Evento especial /pq: botones, selectores y modal propios.
        const handledPQEspecial = await handlePQEspecialInteraction(interaction, client);
        if (handledPQEspecial) return;

        // Selector del comando /elo
        if (interaction.isStringSelectMenu() && interaction.customId === 'elo_select_jornada') {
            await handleEloSelectMenu(interaction);
            return;
        }

        // Botones de publicación del comando /elo
        if (interaction.isButton() && (interaction.customId.startsWith('elo_publish_yes:') || interaction.customId === 'elo_publish_no')) {
            await handleEloPublishButton(interaction);
            return;
        }

        // 2. Manejo del Modal del Dado
        if (
            interaction.isModalSubmit() &&
            interaction.customId === 'modal_dado_lanza'
        ) {
            const handledDado = await handleDadoModalSubmit(interaction);
            if (handledDado) return;
        }

        // 3. Manejo de Interacciones del Panel Admin
        const handledByAdmin = await handleDashAdminInteractions(interaction);
        if (handledByAdmin) return;

        // 4. Manejo de Interacciones del Panel de Google Sheets
        const handledBySheets = await handleSheetsInteraction(interaction);
        if (handledBySheets) return;

        // 5. Manejo de Interacciones de Avisos y Logs
        const handledByAvisos = await handleAvisosInteractions(interaction);
        if (handledByAvisos) return;

        // 6. Si ningún router reclamó el componente
        if (
            interaction.isButton() ||
            interaction.isModalSubmit() ||
            interaction.isAnySelectMenu()
        ) {
            console.warn(
                `⚠ Interacción no reclamada [CustomId: ${interaction.customId}]`
            );
        }

    } catch (error) {
        console.error(
            '❌ Error crítico en el enrutador global de interacciones:',
            error
        );

        if (interaction.isRepliable()) {
            const errorPayload = {
                content: '❌ Hubo un error interno al procesar esta acción.',
                ephemeral: true
            };

            if (interaction.deferred || interaction.replied) {
                await interaction.followUp(errorPayload).catch(() => {});
            } else {
                await interaction.reply(errorPayload).catch(() => {});
            }
        }
    }
}
