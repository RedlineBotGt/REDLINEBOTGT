import { 
    ButtonInteraction,
    StringSelectMenuInteraction, 
    ChannelSelectMenuInteraction,
    ModalSubmitInteraction,
    StringSelectMenuBuilder,
    ChannelSelectMenuBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder, 
    ButtonBuilder, 
    ButtonStyle, 
    ChannelType,
    MessageFlags,
    EmbedBuilder,
    TextChannel
} from 'discord.js';
import { obtenerFormularios, obtenerFormularioPorTitulo, guardarFormulario, eliminarFormulario, guardarPublicacionFormulario } from './formsstorage';


/** Localiza también publicaciones anteriores a la incorporación del registro de IDs. */
async function localizarMensajePublicado(guild: any, tituloFormulario: string): Promise<{ canal: TextChannel; mensaje: any } | null> {
    const customId = `open_form_${encodeURIComponent(tituloFormulario)}`;
    const canales = await guild.channels.fetch();
    for (const canal of canales.values()) {
        if (!canal || !canal.isTextBased() || !('messages' in canal)) continue;
        const canalTexto = canal as TextChannel;
        const mensajes = await canalTexto.messages.fetch({ limit: 100 }).catch(() => null);
        if (!mensajes) continue;
        const mensaje = mensajes.find((msg: any) =>
            msg.components.some((fila: any) =>
                fila.components.some((componente: any) => componente.customId === customId)
            )
        );
        if (mensaje) return { canal: canalTexto, mensaje };
    }
    return null;
}

// Mapas temporales de sesión para la administración
export const recentUserForms = new Map<string, string>();
export const activeEditingForms = new Map<string, string>();

interface PendingFormCreation {
    guildId: string;
    titulo: string;
    preguntas: string[];
}
const pendingFormCreations = new Map<string, PendingFormCreation>();

// 1. Botón "Crear F" (Abre modal de 5 preguntas)
export async function handleDashCrearFormButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_btn_crear_form') return false;

    const modal = new ModalBuilder()
        .setCustomId('modal_crear_5_preguntas')
        .setTitle('Crear Formulario (5 Preguntas)');

    for (let i = 1; i <= 5; i++) {
        const input = new TextInputBuilder()
            .setCustomId(`p${i}`)
            .setLabel(`Pregunta ${i}${i === 1 ? '(Obligatoria)' : '(Opcional)'}`.substring(0, 45))
            .setStyle(TextInputStyle.Short)
            .setRequired(i === 1);

        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    }

    await interaction.showModal(modal);
    return true;
}

// 2. Tras las preguntas, el administrador decide si el formulario pedirá foto.
export async function handleFormCreate5Modal(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId !== 'modal_crear_5_preguntas') return false;

    const guildId = interaction.guildId;
    if (!guildId) return true;

    const preguntas: string[] = [];
    for (let i = 1; i <= 5; i++) {
        try {
            const val = interaction.fields.getTextInputValue(`p${i}`);
            if (val && val.trim().length > 0) preguntas.push(val.trim());
        } catch {}
    }

    if (preguntas.length === 0) {
        await interaction.reply({ content: '❌ Debes añadir al menos una pregunta.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const titulo = `Formulario #${Math.floor(1000 + Math.random() * 9000)}`;
    pendingFormCreations.set(interaction.user.id, { guildId, titulo, preguntas });

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('dash_form_logo_no').setLabel('No').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('dash_form_logo_yes').setLabel('Sí, pedir foto').setStyle(ButtonStyle.Primary).setEmoji('📷')
    );

    await interaction.reply({
        content: '📋 **¿Deseas pedir una foto a las personas que rellenen este formulario?**',
        components: [row],
        flags: [MessageFlags.Ephemeral]
    });
    return true;
}

// Guarda el formulario después de que el administrador haya elegido la configuración de foto.
async function guardarCreacionFormulario(interaction: ButtonInteraction, solicitarFoto: boolean): Promise<void> {
    const pending = pendingFormCreations.get(interaction.user.id);
    if (!pending || pending.guildId !== interaction.guildId) {
        const message = '❌ No encuentro el formulario pendiente. Vuelve a crearlo.';
        if (interaction.isButton()) await interaction.reply({ content: message, flags: [MessageFlags.Ephemeral] });
        else await interaction.reply({ content: message, flags: [MessageFlags.Ephemeral] });
        return;
    }

    await guardarFormulario(pending.guildId, pending.titulo, null, pending.preguntas, solicitarFoto);
    recentUserForms.set(interaction.user.id, pending.titulo);
    pendingFormCreations.delete(interaction.user.id);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('dash_btn_prompt_renombrar').setLabel('Poner nombre personalizado').setStyle(ButtonStyle.Success).setEmoji('✏️')
    );

    const message = `✅ ¡Formulario guardado con **${pending.preguntas.length} preguntas**!\\n- **Título provisional:** ${pending.titulo}\\n- **Pedir foto al responder:** **${solicitarFoto ? 'Sí' : 'No'}**\\n\\nPuedes ponerle un nombre personalizado.`;
    await interaction.update({ content: message, components: [row] });
}

// Botones Sí/No: activan o desactivan el campo obligatorio de foto para los usuarios.
export async function handleFormLogoConfigButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_form_logo_yes' && interaction.customId !== 'dash_form_logo_no') return false;

    const pending = pendingFormCreations.get(interaction.user.id);
    if (!pending || pending.guildId !== interaction.guildId) {
        await interaction.reply({ content: '❌ No encuentro el formulario pendiente. Vuelve a crearlo.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    if (interaction.customId === 'dash_form_logo_no') {
        await guardarCreacionFormulario(interaction, false);
        return true;
    }

    await guardarCreacionFormulario(interaction, true);
    return true;
}

// 3. Botón para renombrar formulario provisional
export async function handlePromptRenombrarButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_btn_prompt_renombrar') return false;

    const modal = new ModalBuilder()
        .setCustomId('modal_renombrar_formulario')
        .setTitle('Personalizar Nombre');

    const input = new TextInputBuilder()
        .setCustomId('nuevo_titulo_input')
        .setLabel('Título / Nombre')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    await interaction.showModal(modal);
    return true;
}

// 4. Modal de renombrar definitivo
export async function handleRenombrarModal(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId !== 'modal_renombrar_formulario') return false;

    const guildId = interaction.guildId;
    if (!guildId) return true;

    const nuevoTitulo = interaction.fields.getTextInputValue('nuevo_titulo_input').trim();
    const viejoTitulo = recentUserForms.get(interaction.user.id);

    if (!nuevoTitulo || !viejoTitulo) return true;

    const formActual = await obtenerFormularioPorTitulo(guildId, viejoTitulo);
    if (!formActual) return true;

    await guardarFormulario(guildId, nuevoTitulo, formActual.canalRespuestas || null, formActual.preguntas, formActual.solicitarLogo);
    await eliminarFormulario(guildId, viejoTitulo);
    recentUserForms.delete(interaction.user.id);

    await interaction.update({
        content: `✅ ¡Formulario guardado como **"${nuevoTitulo}"**!`,
        components: [],
        flags: [MessageFlags.Ephemeral]
    });

    return true;
}

// 5. Botón "Editar F" del panel
export async function handleDashEditarFormButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_btn_editar_form') return false;

    if (!interaction.guildId) {
        await interaction.reply({ content: '❌ Acción no válida.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const formularios = await obtenerFormularios(interaction.guildId);
    const titulos = Object.keys(formularios);

    if (titulos.length === 0) {
        await interaction.reply({ content: '❌ No hay formularios para editar.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const selectMenu = new StringSelectMenuBuilder()
        .setCustomId('dash_select_editar_form')
        .setPlaceholder('✏️ Selecciona el formulario...');

    for (const titulo of titulos.slice(0, 25)) {
        const form = formularios[titulo];
        selectMenu.addOptions({ label: titulo, value: titulo, description: `Preguntas: ${form.preguntas.length}` });
    }

    const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu);
    await interaction.reply({ content: '✏️ **Gestionar Formulario:**', components: [row], flags: [MessageFlags.Ephemeral] });
    return true;
}

// 6. Selección de formulario a editar/borrar
export async function handleDashEditarFormSelect(interaction: StringSelectMenuInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_select_editar_form') return false;

    const tituloFormulario = interaction.values[0];
    activeEditingForms.set(interaction.user.id, tituloFormulario);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('edit_btn_borrar_si').setLabel('Sí, borrar').setStyle(ButtonStyle.Danger).setEmoji('🗑️'),
        new ButtonBuilder().setCustomId('edit_btn_borrar_no').setLabel('No, editar').setStyle(ButtonStyle.Secondary).setEmoji('✏️')
    );

    await interaction.update({ content: `📌 Formulario: **"${tituloFormulario}"**. ¿Borrar o editar?`, components: [row] });
    return true;
}

// 7. Borrar formulario seleccionado
export async function handleEditDeleteButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'edit_btn_borrar_si') return false;

    const guildId = interaction.guildId;
    const tituloFormulario = activeEditingForms.get(interaction.user.id);
    if (!guildId || !tituloFormulario) return true;

    await eliminarFormulario(guildId, tituloFormulario);
    activeEditingForms.delete(interaction.user.id);

    await interaction.update({ content: `✅ ¡Formulario **"${tituloFormulario}"** borrado con éxito!`, components: [] });
    return true;
}

// 8. Continuar editando preguntas
export async function handleEditContinueButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'edit_btn_borrar_no') return false;

    const guildId = interaction.guildId;
    const tituloFormulario = activeEditingForms.get(interaction.user.id);
    if (!guildId || !tituloFormulario) return true;

    const formulario = await obtenerFormularioPorTitulo(guildId, tituloFormulario);
    if (!formulario) return true;

    const modal = new ModalBuilder()
        .setCustomId('modal_editar_formulario_preguntas')
        .setTitle(`Editar: ${tituloFormulario.substring(0, 25)}`);

    for (let i = 0; i < 5; i++) {
        const preguntaActual = formulario.preguntas[i] || '';
        const input = new TextInputBuilder()
            .setCustomId(`p_${i}`)
            .setLabel(`Pregunta ${i + 1}`.substring(0, 45))
            .setStyle(TextInputStyle.Short)
            .setValue(preguntaActual.substring(0, 100))
            .setRequired(i === 0);

        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    }

    await interaction.showModal(modal);
    return true;
}

// 9. Envío del modal de edición de preguntas (Siguiente paso: preguntar si desea cambiar título o canal de respuestas)
export async function handleEditarFormModalSubmit(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId !== 'modal_editar_formulario_preguntas') return false;

    const guildId = interaction.guildId;
    const tituloFormulario = activeEditingForms.get(interaction.user.id);
    if (!guildId || !tituloFormulario) return true;

    const formulario = await obtenerFormularioPorTitulo(guildId, tituloFormulario);
    if (!formulario) return true;

    const nuevasPreguntas: string[] = [];
    for (let i = 0; i < 5; i++) {
        try {
            const val = interaction.fields.getTextInputValue(`p_${i}`);
            if (val && val.trim().length > 0) nuevasPreguntas.push(val.trim());
        } catch {}
    }

    await guardarFormulario(guildId, tituloFormulario, formulario.canalRespuestas || null, nuevasPreguntas, formulario.solicitarLogo);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('edit_btn_titulo_si').setLabel('Cambiar título').setStyle(ButtonStyle.Primary).setEmoji('✏️'),
        new ButtonBuilder().setCustomId('edit_btn_canal_si').setLabel('Cambiar canal respuestas').setStyle(ButtonStyle.Success).setEmoji('📢'),
        new ButtonBuilder().setCustomId('edit_btn_texto_publicado').setLabel('Editar texto publicado').setStyle(ButtonStyle.Primary).setEmoji('📝'),
        new ButtonBuilder().setCustomId('edit_btn_titulo_no').setLabel('Finalizar').setStyle(ButtonStyle.Secondary).setEmoji('✔️')
    );

    await interaction.reply({ 
        content: `✅ ¡Preguntas actualizadas!\n\n¿Qué deseas hacer a continuación?`, 
        components: [row], 
        flags: [MessageFlags.Ephemeral] 
    });
    return true;
}

// 10. Botón para cambiar título en edición
export async function handleEditChangeTitleButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'edit_btn_titulo_si') return false;

    const modal = new ModalBuilder().setCustomId('modal_editar_nuevo_titulo').setTitle('Cambiar Título');
    const input = new TextInputBuilder().setCustomId('nuevo_titulo_editado').setLabel('Nuevo título').setStyle(TextInputStyle.Short).setRequired(true);
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    await interaction.showModal(modal);
    return true;
}

// 11. Modal de nuevo título editado
export async function handleEditarNuevoTituloModalSubmit(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId !== 'modal_editar_nuevo_titulo') return false;

    const guildId = interaction.guildId;
    const nuevoTitulo = interaction.fields.getTextInputValue('nuevo_titulo_editado').trim();
    const viejoTitulo = activeEditingForms.get(interaction.user.id);
    if (!guildId || !nuevoTitulo || !viejoTitulo) return true;

    const formulario = await obtenerFormularioPorTitulo(guildId, viejoTitulo);
    if (!formulario) return true;

    await guardarFormulario(guildId, nuevoTitulo, formulario.canalRespuestas || null, formulario.preguntas, formulario.solicitarLogo);
    if (nuevoTitulo !== viejoTitulo) await eliminarFormulario(guildId, viejoTitulo);
    activeEditingForms.delete(interaction.user.id);

    await interaction.update({ content: `✅ ¡Título actualizado a **"${nuevoTitulo}"**!`, components: [] });
    return true;
}

// 12. Botón para desplegar el selector de nuevo canal de respuestas
export async function handleEditChangeChannelButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'edit_btn_canal_si') return false;

    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('edit_select_nuevo_canal_respuestas')
        .setChannelTypes(ChannelType.GuildText)
        .setPlaceholder('📥 Selecciona el nuevo canal de respuestas...');

    const row = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelect);

    await interaction.update({
        content: '📢 **Selecciona el nuevo canal donde llegarán las respuestas:**',
        components: [row]
    });

    return true;
}

// 13. Selector del nuevo canal de respuestas
export async function handleEditChangeChannelSelect(interaction: ChannelSelectMenuInteraction): Promise<boolean> {
    if (interaction.customId !== 'edit_select_nuevo_canal_respuestas') return false;

    const guildId = interaction.guildId;
    const tituloFormulario = activeEditingForms.get(interaction.user.id);
    if (!guildId || !tituloFormulario) return true;

    const nuevoCanalId = interaction.channels.first()?.id;
    if (!nuevoCanalId) {
        await interaction.update({ content: '❌ No se seleccionó un canal válido.', components: [] });
        return true;
    }

    const formulario = await obtenerFormularioPorTitulo(guildId, tituloFormulario);
    if (!formulario) return true;

    await guardarFormulario(guildId, tituloFormulario, nuevoCanalId, formulario.preguntas, formulario.solicitarLogo);
    activeEditingForms.delete(interaction.user.id);

    await interaction.update({
        content: `✅ ¡Canal de respuestas actualizado a <#${nuevoCanalId}>!\nEl botón publicado mantendrá su funcionamiento intacto enviando los datos aquí.`,
        components: []
    });

    return true;
}


/** Abre el editor del texto del mensaje que ya está publicado, sin crear otro mensaje. */
export async function handleEditPublishedTextButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'edit_btn_texto_publicado') return false;

    const guildId = interaction.guildId;
    const tituloFormulario = activeEditingForms.get(interaction.user.id);
    if (!guildId || !tituloFormulario) {
        await interaction.reply({ content: '❌ No se encontró el formulario que estás editando.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const formulario = await obtenerFormularioPorTitulo(guildId, tituloFormulario);
    if (!formulario) {
        await interaction.reply({ content: '❌ No se encontró el formulario.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    if (!formulario.canalPublicacionId || !formulario.mensajePublicacionId) {
        const encontrado = await localizarMensajePublicado(interaction.guild, tituloFormulario);
        if (!encontrado) {
            await interaction.reply({
                content: '❌ No he podido localizar el mensaje publicado de este formulario. Comprueba que sigue visible en un canal al que el bot tenga acceso.',
                flags: [MessageFlags.Ephemeral]
            });
            return true;
        }
        await guardarPublicacionFormulario(guildId, tituloFormulario, encontrado.canal.id, encontrado.mensaje.id, encontrado.mensaje.embeds[0]?.description || '');
        formulario.canalPublicacionId = encontrado.canal.id;
        formulario.mensajePublicacionId = encontrado.mensaje.id;
        formulario.textoPublicacion = encontrado.mensaje.embeds[0]?.description || '';
    }

    const modal = new ModalBuilder()
        .setCustomId('modal_editar_texto_publicado_formulario')
        .setTitle('Editar texto publicado');
    const input = new TextInputBuilder()
        .setCustomId('nuevo_texto_publicado')
        .setLabel('Texto del mensaje')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setMaxLength(4000)
        .setValue((formulario.textoPublicacion || '').substring(0, 4000));
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    await interaction.showModal(modal);
    return true;
}

/** Actualiza el embed del mensaje original y conserva su botón de inscripción. */
export async function handleEditPublishedTextModalSubmit(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId !== 'modal_editar_texto_publicado_formulario') return false;

    const guildId = interaction.guildId;
    const tituloFormulario = activeEditingForms.get(interaction.user.id);
    if (!guildId || !interaction.guild || !tituloFormulario) {
        await interaction.reply({ content: '❌ No se encontró el formulario que estás editando.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const formulario = await obtenerFormularioPorTitulo(guildId, tituloFormulario);
    if (!formulario) {
        await interaction.reply({ content: '❌ No se encontró el formulario.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const texto = interaction.fields.getTextInputValue('nuevo_texto_publicado').trim();
    try {
        let canal: TextChannel | null = null;
        let mensaje: any = null;
        if (formulario.canalPublicacionId && formulario.mensajePublicacionId) {
            canal = await interaction.guild.channels.fetch(formulario.canalPublicacionId) as TextChannel | null;
            if (canal) mensaje = await canal.messages.fetch(formulario.mensajePublicacionId).catch(() => null);
        }
        if (!canal || !mensaje) {
            const encontrado = await localizarMensajePublicado(interaction.guild, tituloFormulario);
            if (!encontrado) {
                await interaction.reply({ content: '❌ No he podido localizar el mensaje publicado de este formulario.', flags: [MessageFlags.Ephemeral] });
                return true;
            }
            canal = encontrado.canal;
            mensaje = encontrado.mensaje;
        }
        const embed = mensaje.embeds[0]
            ? EmbedBuilder.from(mensaje.embeds[0])
            : new EmbedBuilder().setFooter({ text: interaction.guild.name || 'Servidor' });
        embed.setDescription(texto || '\u200b');

        await mensaje.edit({
            embeds: [embed],
            components: mensaje.components
        });
        await guardarPublicacionFormulario(
            guildId,
            tituloFormulario,
            canal.id,
            mensaje.id,
            texto
        );

        await interaction.reply({
            content: '✅ Texto actualizado en el mensaje que ya estaba publicado. El botón de inscripción se ha conservado.',
            flags: [MessageFlags.Ephemeral]
        });
    } catch (error) {
        console.error('❌ Error editando el mensaje publicado del formulario:', error);
        await interaction.reply({
            content: '❌ No se pudo editar el mensaje publicado. Comprueba que el bot conserva permisos para ver el canal y administrar mensajes.',
            flags: [MessageFlags.Ephemeral]
        });
    }
    return true;
}

// 14. Finalizar edición sin más cambios
export async function handleEditFinishButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'edit_btn_titulo_no') return false;

    activeEditingForms.delete(interaction.user.id);
    await interaction.update({ content: `✅ ¡Edición finalizada con éxito!`, components: [] });
    return true;
}
