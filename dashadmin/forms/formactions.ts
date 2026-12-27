import { 
    ButtonInteraction,
    EmbedBuilder,
    StringSelectMenuInteraction, 
    ChannelSelectMenuInteraction,
    ModalSubmitInteraction,
    StringSelectMenuBuilder,
    ChannelSelectMenuBuilder,
    ModalBuilder,
    FileUploadBuilder,
    LabelBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder, 
    ButtonBuilder, 
    ButtonStyle, 
    ChannelType,
    TextChannel,
    MessageFlags 
} from 'discord.js';
import { obtenerFormularios, obtenerFormularioPorTitulo, guardarFormulario, guardarPublicacionFormulario } from './formsstorage';
import { appendSheetData, getSheetData, updateSheetData } from '../../dashsheet/sheetsService';

// Mapa temporal para recordar qué formulario y canal de publicación se están configurando durante el flujo de colocación
export const colocationContext = new Map<string, { titulo: string; canalPublicacionId: string; canalRespuestasId?: string }>();

// 1. Maneja el clic en el botón "Formulario" (Colocar) del panel
export async function handleDashColocarButton(interaction: ButtonInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_btn_colocar_form') return false;

    if (!interaction.guildId) {
        await interaction.reply({ content: '❌ Acción no válida fuera de un servidor.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const formularios = await obtenerFormularios(interaction.guildId);
    const titulos = Object.keys(formularios);

    if (titulos.length === 0) {
        await interaction.reply({
            content: '❌ No hay formularios guardados en este servidor para colocar.',
            flags: [MessageFlags.Ephemeral]
        });
        return true;
    }

    const selectMenu = new StringSelectMenuBuilder()
        .setCustomId('dash_select_colocar_form')
        .setPlaceholder('📌 Selecciona el formulario que deseas colocar...');

    for (const titulo of titulos.slice(0, 25)) {
        const form = formularios[titulo];
        selectMenu.addOptions({
            label: titulo,
            value: titulo,
            description: `Preguntas: ${form.preguntas.length}`
        });
    }

    const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu);

    await interaction.reply({
        content: '📌 **Colocar Formulario:** Selecciona de la lista el formulario que deseas publicar:',
        components: [row],
        flags: [MessageFlags.Ephemeral]
    });

    return true;
}

// 2. Maneja la selección del formulario para colocar
export async function handleDashColocarFormSelect(interaction: StringSelectMenuInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_select_colocar_form') return false;

    if (!interaction.guildId) {
        await interaction.update({ content: '❌ Acción no válida fuera de un servidor.', components: [] });
        return true;
    }

    const tituloFormulario = interaction.values[0];

    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId(`dash_channel_publi_${encodeURIComponent(tituloFormulario)}`)
        .setChannelTypes(ChannelType.GuildText)
        .setPlaceholder('📺 Selecciona el canal donde se PUBLICARÁ el botón...');

    const row = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelect);

    await interaction.update({
        content: `📌 Has seleccionado el formulario: **"${tituloFormulario}"**.\nAhora selecciona el canal donde se **enviará el botón**:`,
        components: [row]
    });

    return true;
}

// 3. Selecciona el canal de publicación y pide el canal de respuestas
export async function handleDashColocarPubliChannelSelect(interaction: ChannelSelectMenuInteraction): Promise<boolean> {
    if (!interaction.customId.startsWith('dash_channel_publi_')) return false;

    if (!interaction.guildId) {
        await interaction.update({ content: '❌ Acción no válida fuera de un servidor.', components: [] });
        return true;
    }

    const encodedTitle = interaction.customId.replace('dash_channel_publi_', '');
    const tituloFormulario = decodeURIComponent(encodedTitle);
    const canalPubliId = interaction.channels.first()?.id;

    if (!canalPubliId) {
        await interaction.update({ content: '❌ No se seleccionó ningún canal válido.', components: [] });
        return true;
    }

    colocationContext.set(interaction.user.id, { titulo: tituloFormulario, canalPublicacionId: canalPubliId });

    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('dash_channel_respuestas_final')
        .setChannelTypes(ChannelType.GuildType ? ChannelType.GuildText : ChannelType.GuildText)
        .setPlaceholder('📥 Selecciona el canal donde llegarán las RESPUESTAS...');

    const row = new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelect);

    await interaction.update({
        content: `📺 Canal de publicación seleccionado (<#${canalPubliId}>).\n\n📌 **Paso final:** Selecciona el canal de **respuestas**:`,
        components: [row]
    });

    return true;
}

// 4. Canal de respuestas final, guarda y publica el botón
export async function handleDashColocarRespuestasChannelSelect(interaction: ChannelSelectMenuInteraction): Promise<boolean> {
    if (interaction.customId !== 'dash_channel_respuestas_final') return false;

    if (!interaction.guildId) {
        await interaction.update({ content: '❌ Acción no válida fuera de un servidor.', components: [] });
        return true;
    }

    const context = colocationContext.get(interaction.user.id);
    if (!context) {
        await interaction.update({ content: '❌ Se perdió la sesión de colocación. Vuelve a iniciar.', components: [] });
        return true;
    }

    const canalRespuestasId = interaction.channels.first()?.id;
    if (!canalRespuestasId) {
        await interaction.update({ content: '❌ No se seleccionó un canal de respuestas válido.', components: [] });
        return true;
    }

    context.canalRespuestasId = canalRespuestasId;
    colocationContext.set(interaction.user.id, context);

    const modal = new ModalBuilder()
        .setCustomId('modal_texto_publicacion_formulario')
        .setTitle('Texto del formulario');

    const input = new TextInputBuilder()
        .setCustomId('texto_embed_formulario')
        .setLabel('Texto que aparecerá en el mensaje')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setMaxLength(4000)
        .setPlaceholder('Escribe aquí el texto que quieras mostrar...');

    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    await interaction.showModal(modal);
    return true;
}

// 5. Publica el embed personalizado y el botón del formulario.
export async function handleFormPublishTextModal(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (interaction.customId !== 'modal_texto_publicacion_formulario') return false;
    if (!interaction.guildId || !interaction.guild) {
        await interaction.reply({ content: '❌ Acción no válida fuera de un servidor.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const context = colocationContext.get(interaction.user.id);
    if (!context?.canalRespuestasId) {
        await interaction.reply({ content: '❌ Se perdió la sesión de colocación. Vuelve a iniciar.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const formulario = await obtenerFormularioPorTitulo(interaction.guildId, context.titulo);
    if (!formulario) {
        await interaction.reply({ content: '❌ El formulario ya no existe.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const canalDestinoPubli = await interaction.guild.channels.fetch(context.canalPublicacionId) as TextChannel | null;
    if (!canalDestinoPubli || !canalDestinoPubli.isTextBased()) {
        await interaction.reply({ content: '❌ No se encontró el canal de publicación.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const texto = interaction.fields.getTextInputValue('texto_embed_formulario').trim();
    const embed = new EmbedBuilder().setFooter({ text: interaction.guild.name || 'Servidor' });
    if (texto) embed.setDescription(texto);

    const botonAzul = new ButtonBuilder()
        .setCustomId(`open_form_${encodeURIComponent(context.titulo)}`)
        .setLabel(context.titulo.substring(0, 80))
        .setStyle(ButtonStyle.Primary);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(botonAzul);

    await guardarFormulario(interaction.guildId, context.titulo, context.canalRespuestasId, formulario.preguntas, formulario.solicitarLogo);
    const mensajePublicado = await canalDestinoPubli.send({ embeds: [embed], components: [row] });
    await guardarPublicacionFormulario(
        interaction.guildId,
        context.titulo,
        canalDestinoPubli.id,
        mensajePublicado.id,
        texto
    );
    colocationContext.delete(interaction.user.id);

    await interaction.reply({
        content: `✅ ¡Formulario **"${context.titulo}"** colocado con éxito!\\n- **Botón en:** <#${context.canalPublicacionId}>\\n- **Respuestas en:** <#${context.canalRespuestasId}>`,
        flags: [MessageFlags.Ephemeral]
    });
    return true;
}

// 5. Clic en el botón publicado para abrir el modal al usuario
export async function handleFormButtonClick(interaction: ButtonInteraction): Promise<boolean> {
    if (!interaction.customId.startsWith('open_form_')) return false;

    if (!interaction.guildId) {
        await interaction.reply({ content: '❌ Este botón solo se puede usar dentro de un servidor.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const tituloFormulario = decodeURIComponent(interaction.customId.replace('open_form_', ''));
    const formulario = await obtenerFormularioPorTitulo(interaction.guildId, tituloFormulario);

    if (!formulario || !formulario.preguntas) {
        await interaction.reply({ content: '❌ Este formulario ya no está disponible.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const preguntasValidas = formulario.preguntas.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    if (preguntasValidas.length === 0) {
        await interaction.reply({ content: '❌ Este formulario no tiene preguntas válidas.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    const modal = new ModalBuilder()
        .setCustomId(`submit_form_${encodeURIComponent(tituloFormulario)}`)
        .setTitle(formulario.titulo.substring(0, 45));

    preguntasValidas.slice(0, 5).forEach((pregunta, index) => {
        const input = new TextInputBuilder()
            .setCustomId(`p_${index}`)
            .setStyle(TextInputStyle.Short)
            .setRequired(true);

        modal.addLabelComponents(
            new LabelBuilder()
                .setLabel(pregunta.substring(0, 45))
                .setTextInputComponent(input)
        );
    });

    // El campo de foto solo aparece si el administrador lo activó al crear el formulario.
    if (formulario.solicitarLogo) {
        const upload = new FileUploadBuilder()
            .setCustomId('team_logo')
            .setMinValues(1)
            .setMaxValues(1)
            .setRequired(true);

        modal.addLabelComponents(
            new LabelBuilder()
                .setLabel('Adjunta tu foto')
                .setDescription('Este campo es obligatorio')
                .setFileUploadComponent(upload)
        );
    }

    await interaction.showModal(modal);
    return true;
}

const actualizacionesDorsalesT3 = new Map<string, Promise<void>>();

async function actualizarEmbedDorsalesT3(
    guild: NonNullable<ModalSubmitInteraction['guild']>,
    canalRespuestas: TextChannel
): Promise<void> {
    const clave = `${guild.id}:inscripcion-t3`;
    const anterior = actualizacionesDorsalesT3.get(clave) || Promise.resolve();

    const actualizacion = anterior.catch(() => undefined).then(async () => {
        const filas = await getSheetData('i3!D2:D') || [];
        const dorsales = filas
            .map(fila => String(fila?.[0] ?? '').trim().replace(/^#/, '').trim())
            .filter(valor => /^\d+$/.test(valor));

        const embed = new EmbedBuilder()
            .setTitle('DORSALES OCUPADOS')
            .setDescription(dorsales.length ? dorsales.map(numero => `#${numero}`).join('  •  ') : '—');

        const mensajes = await canalRespuestas.messages.fetch({ limit: 100 });
        const mensajeExistente = mensajes.find(mensaje =>
            mensaje.author.id === guild.client.user?.id &&
            mensaje.embeds.some(e => e.title === 'DORSALES OCUPADOS')
        );

        if (mensajeExistente) {
            await mensajeExistente.edit({ embeds: [embed] });
        } else {
            await canalRespuestas.send({ embeds: [embed] });
        }
    });

    actualizacionesDorsalesT3.set(clave, actualizacion);
    try {
        await actualizacion;
    } finally {
        if (actualizacionesDorsalesT3.get(clave) === actualizacion) {
            actualizacionesDorsalesT3.delete(clave);
        }
    }
}

const PUBLIC_INSCRIPTIONS_GUILD_ID = "1479938733301039216";
const PUBLIC_INSCRIPTIONS_CHANNEL_ID = "1572244681297760368";
const PUBLIC_INSCRIPTIONS_MESSAGE_ID = "1574730965962465344";
const PUBLIC_INSCRIPTIONS_FOOTER = "redline-public-inscriptions:" + PUBLIC_INSCRIPTIONS_GUILD_ID + ":Inscripciones";

async function actualizarListaPublicaInscripciones(
    guild: import('discord.js').Guild,
    formulario: NonNullable<Awaited<ReturnType<typeof obtenerFormularioPorTitulo>>>,
    currentUserId?: string,
    currentAnswer?: string
): Promise<void> {
    if (!guild || guild.id !== PUBLIC_INSCRIPTIONS_GUILD_ID) return;
    if (formulario.titulo.trim().toLowerCase() !== "inscripciones") return;
    // El botón ya estaba publicado antes de añadir estos metadatos a MongoDB.
    // Para este formulario concreto, los IDs fijados arriba son la referencia válida.

    const canalRespuestas = await guild.channels.fetch(formulario.canalRespuestas || "");
    if (!canalRespuestas?.isTextBased() || !("messages" in canalRespuestas)) return;

    const respuestasPorUsuario = new Map<string, string>();
    const primeraPregunta = formulario.preguntas?.[0]?.trim() || "";
    const marcadorPrimeraPregunta = primeraPregunta ? `> **${primeraPregunta}**\n` : "";

    const historial = await canalRespuestas.messages.fetch({ limit: 100 });
    for (const mensaje of historial.values()) {
        if (mensaje.author.id !== guild.client.user?.id) continue;
        if (!mensaje.content.includes("📥 **Nueva Respuesta de Formulario**")) continue;
        if (!mensaje.content.includes("📋 **Formulario:** *" + formulario.titulo + "*")) continue;

        const coincidencia = mensaje.content.match(/<@!?(\d+)>/);
        if (!coincidencia?.[1]) continue;

        let respuesta = "";
        if (marcadorPrimeraPregunta) {
            const inicio = mensaje.content.indexOf(marcadorPrimeraPregunta);
            if (inicio >= 0) {
                const desde = inicio + marcadorPrimeraPregunta.length;
                const fin = mensaje.content.indexOf("\n\n", desde);
                respuesta = mensaje.content.slice(desde, fin >= 0 ? fin : undefined).trim();
            }
        }
        if (respuesta) respuestasPorUsuario.set(coincidencia[1], respuesta);
    }

    if (currentUserId && currentAnswer?.trim()) {
        respuestasPorUsuario.set(currentUserId, currentAnswer.trim());
    }

    // RollingWheels queda excluido de la lista pública, aunque ya estuviera inscrito.
    const respuestas = Array.from(respuestasPorUsuario.values())
        .filter(respuesta => !respuesta.toLowerCase().replace(/\s+/g, "").includes("rollingwheels"));
    const lineas = respuestas.map((respuesta, index) =>
        `**${index + 1}.** ${respuesta.replace(/\n/g, " ").substring(0, 250)}`
    );
    let descripcion = lineas.join("\n") || "Todavía no hay respuestas.";
    if (descripcion.length > 4000) descripcion = descripcion.substring(0, 3990) + "\n…";

    const embed = new EmbedBuilder()
        .setTitle("🏁 LISTA DE INSCRITOS")
        .setDescription(descripcion);

    const canalPublico = await guild.channels.fetch(PUBLIC_INSCRIPTIONS_CHANNEL_ID);
    if (!canalPublico?.isTextBased() || !("messages" in canalPublico)) return;

    const mensajesPublicos = await canalPublico.messages.fetch({ limit: 100 });
    const listaExistente = mensajesPublicos.find(mensaje =>
        mensaje.author.id === guild.client.user?.id &&
        mensaje.embeds.some(e => e.title === "🏁 LISTA DE INSCRITOS")
    );

    if (listaExistente) {
        await listaExistente.edit({ embeds: [embed] });
    } else {
        await canalPublico.send({ embeds: [embed] });
    }
}

export async function inicializarListaPublicaInscripciones(client: import('discord.js').Client): Promise<void> {
    try {
        const guild = await client.guilds.fetch(PUBLIC_INSCRIPTIONS_GUILD_ID);
        const formularios = await obtenerFormularios(guild.id);
        const formulario = Object.values(formularios).find(form =>
            form.titulo.trim().toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '') === "inscripciones"
        );
        if (!formulario) {
            console.warn("[INSCRIPCIONES] No se encontró el formulario. Formularios disponibles:", Object.keys(formularios));
            return;
        }
        console.log("[INSCRIPCIONES] Formulario localizado:", formulario.titulo, "| canal:", formulario.canalPublicacionId, "| mensaje:", formulario.mensajePublicacionId);
        await actualizarListaPublicaInscripciones(guild, formulario);
        console.log("[INSCRIPCIONES] Lista pública inicializada con las inscripciones existentes.");
    } catch (error) {
        console.error("[INSCRIPCIONES] No se pudo inicializar la lista pública:", error);
    }
}

async function finalizarEnvioFormulario(
    interaction: ModalSubmitInteraction | ButtonInteraction,
    formulario: Awaited<ReturnType<typeof obtenerFormularioPorTitulo>>,
    answers: string[],
    logo?: { url: string; name: string }
): Promise<void> {
    const guild = interaction.guild;
    if (!formulario || !formulario.canalRespuestas || !guild) {
        await interaction.editReply({ content: '❌ Formulario o canal de respuestas no disponible.' });
        return;
    }

    let resumen = `📥 **Nueva Respuesta de Formulario**\n📋 **Formulario:** *${formulario.titulo}*\n👤 **Usuario:** <@${interaction.user.id}>\n\n`;
    formulario.preguntas.forEach((pregunta, index) => {
        resumen += `> **${pregunta}**\n${answers[index] || ''}\n\n`;
    });
    const serverName = guild.name || 'Servidor';
    resumen += `— *${serverName}*`;

    const tituloNormalizado = formulario.titulo
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');


    // Lista pública limitada al mensaje de inscripción indicado; un fallo no bloquea el envío.
    try {
        await actualizarListaPublicaInscripciones(guild, formulario, interaction.user.id, answers[0] || '');
    } catch (listError) {
        console.error('❌ Error actualizando la lista pública de Inscripciones:', listError);
    }

    if (tituloNormalizado === 'inscripcion t3') {
        try {
            const member = await guild.members.fetch(interaction.user.id).catch(() => null);
            const nombreDiscord = member?.displayName || interaction.user.globalName || interaction.user.username;
            const respuesta1 = answers[0] || '';
            const respuesta2 = answers[1] || '';

            // Buscar la primera fila realmente vacía desde la fila 2.
            // No usar values.append: Google puede detectar una tabla más abajo
            // y colocar la inscripción al final (por ejemplo, en la fila 30).
            const filasExistentes = await getSheetData('i3!A2:A') || [];
            const indiceVacio = filasExistentes.findIndex(
                fila => !String(fila?.[0] ?? '').trim()
            );
            const filaDestino = indiceVacio >= 0
                ? indiceVacio + 2
                : filasExistentes.length + 2;

            await updateSheetData(`i3!A${filaDestino}:D${filaDestino}`, [[
                nombreDiscord,
                `<@${interaction.user.id}>`,
                respuesta1,
                respuesta2
            ]]);
            console.log('✅ [Google Sheets] Inscripción T3 añadida correctamente en i3.');

            // Asignar el rol de inscripción T3 por su ID, sólo si el piloto aún no lo tiene.
            try {
                const rolInscripcionT3 = guild.roles.cache.get('1577775671923707944');
                if (!member) {
                    console.warn('⚠️ [Roles] No se pudo obtener el miembro para asignar el rol de Inscripción T3.');
                } else if (!rolInscripcionT3) {
                    console.warn('⚠️ [Roles] No se encontró el rol 1577775671923707944 en el servidor.');
                } else if (!member.roles.cache.has('1577775671923707944')) {
                    await member.roles.add(rolInscripcionT3);
                    console.log(`🏷️ [Roles] Rol de Inscripción T3 asignado a ${interaction.user.username}.`);
                }
            } catch (roleError) {
                console.error('❌ Error asignando el rol de Inscripción T3:', roleError);
            }

            // Reescribir el mismo embed con los dorsales de la pregunta 2.
            try {
                const canalFormulario = formulario.canalPublicacionId
                    ? await guild.channels.fetch(formulario.canalPublicacionId) as TextChannel | null
                    : null;
                if (canalFormulario?.isTextBased() && 'messages' in canalFormulario) {
                    await actualizarEmbedDorsalesT3(guild, canalFormulario);
                } else {
                    console.warn('⚠️ [GTCUP3] No se encontró el canal donde está publicado el formulario para actualizar los dorsales.');
                }
            } catch (embedError) {
                console.error('❌ Error actualizando el embed de dorsales GTCUP3:', embedError);
            }
        } catch (sheetError) {
            console.error('❌ Error al guardar la inscripción T3 en Google Sheets:', sheetError);
            await interaction.editReply({
                content: '❌ No se pudo guardar tu inscripción en Google Sheets. No se ha confirmado el envío; avisa a Dirección.'
            });
            return;
        }
    }

    if (tituloNormalizado === 'inscripcioncup') {
        try {
            const idPsn = answers[0] || '';
            const apodoGt7 = answers[1] || '';
            const rawNumero = (answers[2] || '').trim();
            const numeroFormateado = `#${rawNumero.replace(/^#/, '')}`;
            const rowData = [
                interaction.user.username,
                `<@${interaction.user.id}>`,
                idPsn,
                apodoGt7,
                numeroFormateado
            ];

            await appendSheetData('Inscripción!A:E', [rowData]);
            console.log('✅ [Google Sheets] Inscripción añadida correctamente a la pestaña "Inscripción".');

            try {
                const member = await guild.members.fetch(interaction.user.id).catch(() => null);
                if (member) {
                    const roleGtCup2 = guild.roles.cache.find(
                        r => r.name.toLowerCase() === 'gtcup2' || r.name.toLowerCase() === 'gt cup 2'
                    );
                    if (roleGtCup2) {
                        await member.roles.add(roleGtCup2);
                        console.log(`🏷️ [Roles] Rol @${roleGtCup2.name} asignado a ${interaction.user.username}.`);
                    } else {
                        console.warn('⚠️ [Roles] No se encontró el rol "GtCup2" en el servidor.');
                    }
                }
            } catch (roleErr) {
                console.error('❌ Error asignando el rol @GtCup2:', roleErr);
            }

            try {
                const sheetRows = await getSheetData('Inscripción!A:E');
                if (sheetRows && sheetRows.length > 0) {
                    let listaTexto = '🏁 **LISTA OFICIAL DE INSCRITOS (GtCup2)**\n\n';
                    sheetRows.forEach((row, idx) => {
                        const mencionUsuario = row[1] || `<@${interaction.user.id}>`;
                        const apodo = row[3] || row[0] || 'Piloto';
                        const dorsal = row[4] || '';
                        listaTexto += `**${idx + 1}.** ${mencionUsuario} (${apodo}) - Dorsal: \`${dorsal}\`\n`;
                    });
                    listaTexto += `\n— *Total inscritos: ${sheetRows.length}*`;
                    const canalRespuestas = await guild.channels.fetch(formulario.canalRespuestas) as TextChannel;
                    if (canalRespuestas && canalRespuestas.isTextBased()) {
                        await canalRespuestas.send({ content: listaTexto });
                    }
                }
            } catch (listErr) {
                console.error('❌ Error publicando la lista de inscritos:', listErr);
            }
        } catch (sheetError) {
            console.error('❌ Error al guardar la inscripción en Google Sheets:', sheetError);
        }
    }

    try {
        const canalRespuestas = await guild.channels.fetch(formulario.canalRespuestas) as TextChannel;
        if (!canalRespuestas || !canalRespuestas.isTextBased()) {
            await interaction.editReply({ content: '❌ No se encontró el canal de respuestas.' });
            return;
        }

        const files = logo ? [{ attachment: logo.url, name: logo.name || 'logo-equipo' }] : [];
        await canalRespuestas.send({ content: resumen, files });
        await interaction.editReply({ content: '✅ ¡Tus respuestas se han enviado correctamente!' });
    } catch (error) {
        console.error('❌ Error al enviar respuestas:', error);
        await interaction.editReply({ content: '❌ Ocurrió un error al enviar las respuestas.' });
    }
}

// 6. Envío de respuestas. Si el formulario pide logo, se retiene todo hasta recibirlo.
export async function handleFormSubmitModal(interaction: ModalSubmitInteraction): Promise<boolean> {
    if (!interaction.customId.startsWith('submit_form_')) return false;

    if (!interaction.guildId || !interaction.guild) {
        await interaction.reply({ content: '❌ Solo dentro de un servidor.', flags: [MessageFlags.Ephemeral] });
        return true;
    }

    await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });

    const tituloFormulario = decodeURIComponent(interaction.customId.replace('submit_form_', ''));
    const formulario = await obtenerFormularioPorTitulo(interaction.guildId, tituloFormulario);

    if (!formulario || !formulario.canalRespuestas) {
        await interaction.editReply({ content: '❌ Formulario o canal de respuestas no disponible.' });
        return true;
    }

    const answers = formulario.preguntas.map((_, index) =>
        interaction.fields.getTextInputValue(`p_${index}`)
    );

    if (!formulario.solicitarLogo) {
        await finalizarEnvioFormulario(interaction, formulario, answers);
        return true;
    }

    const attachment = interaction.fields.getUploadedFiles('team_logo', true)?.first();
    if (!attachment) {
        await interaction.editReply({ content: '❌ Debes adjuntar una foto para enviar este formulario.' });
        return true;
    }

    const isImage = attachment.contentType
        ? attachment.contentType.startsWith('image/')
        : /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(attachment.name || '');

    if (!isImage) {
        await interaction.editReply({ content: '❌ El archivo adjunto debe ser una imagen.' });
        return true;
    }

    await finalizarEnvioFormulario(interaction, formulario, answers, {
        url: attachment.url,
        name: attachment.name || 'foto-formulario.png'
    });
    return true;
}

