import { 
    handleEncuestaStart,
    handleEncuestaFlow,
    handleEncuestaPreSelections, 
    handleEncuestaOpenModalButton, 
    handleEncuestaFinalSubmit,
    handlePollManagement
} from './encuestasmanager';

/**
 * Enrutador local del submódulo de Encuestas.
 */
export async function handleEncuestaInteractions(interaction: any): Promise<boolean> {
    try {
        // Gestión de encuestas ya publicadas (modificar/cancelar).
        if (interaction.isButton() || interaction.isModalSubmit() || interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu() || interaction.isStringSelectMenu()) {
            const handledManagement = await handlePollManagement(interaction);
            if (handledManagement) return true;
        }
        // 1. Entrada al menú de encuestas y opciones Crear / Gestionar
        if (interaction.isButton()) {
            if (await handleEncuestaStart(interaction)) return true;
            if (await handleEncuestaFlow(interaction)) return true;
        }

        // 2. Menús desplegables previos (canales, duración, etc.)
        if (
            (interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu() || interaction.isStringSelectMenu()) &&
            ['encuesta_pre_publish_channel', 'encuesta_pre_role', 'encuesta_pre_log_channel', 'encuesta_pre_aviso_channel', 'encuesta_pre_duration'].includes(interaction.customId)
        ) {
            return await handleEncuestaPreSelections(interaction);
        }

        // 3. Botón para abrir el formulario modal final
        if (interaction.isButton() && interaction.customId === 'encuesta_btn_open_modal') {
            return await handleEncuestaOpenModalButton(interaction);
        }

        // 4. Envío del modal con los datos de la encuesta
        if (interaction.isModalSubmit() && interaction.customId === 'modal_encuesta_final') {
            return await handleEncuestaFinalSubmit(interaction);
        }

        return false;
    } catch (error) {
        console.error('❌ Error en el enrutador de Encuestas (interactionencuesta):', error);
        return false;
    }
}
