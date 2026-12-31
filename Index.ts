
import {
    Client,
    GatewayIntentBits,
    Collection,
    Interaction,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    REST,
    Routes,
} from 'discord.js';

import {
    MongoClient,
    Collection as MongoCollection
} from 'mongodb';

import { handleGlobalInteraction } from './generalinteraction';
import { setupNicknameSystem } from './dashadmin/nickname/nicknamemanager';
import { setupWelcomeSystem } from './dashadmin/welcome/welcomemanager';
import { setupAvisosSystem } from './dashadmin/avisos/avisosmanager';

import {
    setupPollSystem,
    handleEncuestaReactionAdd
} from './dashadmin/encuestas/encuestasmanager';

import { setupEventWorker } from './dashadmin/eventos/eventosworker';
import { inicializarListaPublicaInscripciones } from './dashadmin/forms/formactions';
import { startScheduledWorker } from './dashadmin/scheduled/scheduledworker';

import express from 'express';

// =====================================================
// REDES DE SEGURIDAD GLOBAL
// =====================================================

process.on('unhandledRejection', (reason, promise) => {
    console.error(
        '⚠️ [Anti-Crash] Promesa rechazada no capturada:',
        reason
    );
});

process.on('uncaughtException', (error) => {
    console.error(
        '💥 [Anti-Crash] Excepción no capturada:',
        error
    );
});

// =====================================================
// SERVIDOR WEB EXPRESS
// Solo comprobación de salud para Render.
// Academia ya no se sirve desde REDLINE.
// =====================================================

const app = express();

const PORT = Number(process.env.PORT) || 10000;

// Ruta principal para comprobar que REDLINE está activo.
app.get('/', (req, res) => {
    res.status(200).send('REDLINE Bot GT activo');
});

// Ruta de comprobación de salud.
app.get('/health', (req, res) => {
    res.status(200).json({
        success: true,
        service: 'REDLINE Bot GT'
    });
});

const server = app.listen(PORT, () => {
    console.log(
        `🌐 Servidor de salud HTTP activo en el puerto ${PORT}`
    );
});

server.on('error', (error) => {
    console.error(
        '❌ Error en el servidor HTTP:',
        error
    );
});

// =====================================================
// COMANDOS SLASH
// =====================================================

import * as dashCommand from './commands/dash';
import * as dashStaffCommand from './commands/dashstaff';
import * as dadoCommand from './commands/dado';
import * as borrarCommand from './commands/borrar';
import * as msnCommand from './commands/msn';
import * as draftCommand from './commands/draft';
import * as listaCommand from './commands/lista';
import * as transCommand from './commands/trans';
import * as titularesCommand from './commands/titulares';
import * as reservasCommand from './commands/reservas';
import * as eloCommand from './commands/elo';
import * as dashSheetsCommand from './dashsheet/dashsheet';
import * as clasificacionCommand from './commands/clasificacion';
import * as dashAdminCommand from './dashadmin/dashadmin';
import * as pqEspecialCommand from './commands/pqEspecial';

// =====================================================
// CONEXIÓN CENTRALIZADA A MONGODB
// =====================================================

let cachedCollection: MongoCollection | null = null;

let mongoConnectionPromise: Promise<MongoCollection> | null = null;

export async function getEventsCollection(): Promise<MongoCollection> {
    if (cachedCollection) {
        return cachedCollection;
    }

    if (mongoConnectionPromise) {
        return mongoConnectionPromise;
    }

    mongoConnectionPromise = (async () => {
        const uri =
            process.env.MONGODB_URI ||
            process.env.MONGO_URI ||
            process.env.DATABASE_URL ||
            process.env.MONGO_URL;

        if (!uri) {
            throw new Error(
                'No se encontró ninguna variable de entorno para MongoDB.'
            );
        }

        const mongoClient = new MongoClient(uri, {
            serverSelectionTimeoutMS: 10000
        });

        await mongoClient.connect();

        cachedCollection = mongoClient
            .db()
            .collection('events');

        console.log('✅ Conexión con MongoDB establecida.');

        return cachedCollection;
    })();

    try {
        return await mongoConnectionPromise;
    } catch (error) {
        mongoConnectionPromise = null;
        cachedCollection = null;
        throw error;
    }
}

// =====================================================
// CLIENTE DISCORD
// =====================================================

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMessageReactions
    ]
}) as Client & {
    commands: Collection<string, any>;
};

// =====================================================
// REGISTRO DE COMANDOS
// =====================================================

client.commands = new Collection();

const commandsList = [
    dashCommand,
    dashStaffCommand,
    dadoCommand,
    borrarCommand,
    msnCommand,
    draftCommand,
    listaCommand,
    transCommand,
    titularesCommand,
    reservasCommand,
    eloCommand,
    dashSheetsCommand,
    clasificacionCommand,
    dashAdminCommand,
    pqEspecialCommand
];

for (const cmd of commandsList) {
    if ('data' in cmd && 'execute' in cmd) {
        client.commands.set(
            (cmd.data as any).name,
            cmd
        );
    }
}

// =====================================================
// DIAGNÓSTICO DEL WEBSOCKET
// =====================================================

client.on('debug', (info) => {
    console.log(`[Discord Debug] ${info}`);
});

client.on('shardDisconnect', (event, id) => {
    console.warn(
        `[Gateway] Shard ${id} desconectado.`
    );
});

client.on('shardError', (error, shardId) => {
    console.error(
        `[Gateway] Error en Shard ${shardId}:`,
        error
    );
});

// =====================================================
// ARRANQUE DE SISTEMAS AL CONECTAR DISCORD
// =====================================================

client.once('ready', () => {
    console.log(
        `🤖 [DISCORDBOT] Bot conectado como ${client.user?.tag}`
    );

    setupNicknameSystem(client);
    setupWelcomeSystem(client);
    setupAvisosSystem(client);
    setupPollSystem(client);
    setupEventWorker(client);
    startScheduledWorker(client);
    pqEspecialCommand.startPQEspecialWorker(client);

    // Registra /pq sin sobrescribir ni borrar el resto de comandos globales.
    void (async () => {
        try {
            const token = process.env.DISCORD_TOKEN;
            const clientId = process.env.CLIENT_ID;
            if (!token || !clientId) {
                console.warn('[PQ ESPECIAL] Faltan DISCORD_TOKEN o CLIENT_ID; /pq no se pudo registrar automáticamente.');
                return;
            }
            const rest = new REST({ version: '10' }).setToken(token);
            await rest.post(Routes.applicationCommands(clientId), {
                body: pqEspecialCommand.data.toJSON()
            });
            console.log('✅ [PQ ESPECIAL] Comando /pq registrado/actualizado.');
        } catch (error) {
            console.error('❌ [PQ ESPECIAL] No se pudo registrar /pq:', error);
        }
    })();

    void inicializarListaPublicaInscripciones(client);

    // Corrección puntual del botón REPORTE en el panel ya publicado.
    void (async () => {
        try {
            const channel = await client.channels.fetch('1463095951492386888');
            if (!channel || !channel.isTextBased() || !('messages' in channel)) {
                console.warn('[REPORTE] No se pudo acceder al canal del panel.');
                return;
            }

            const message = await channel.messages.fetch('1555166534576382016');
            const rows = message.components.map(row => {
                const updatedRow = new ActionRowBuilder<ButtonBuilder>();
                for (const component of row.components) {
                    if (component.type === 2 && 'customId' in component && component.customId === 'btn_abrir_reporte') {
                        updatedRow.addComponents(
                            ButtonBuilder.from(component as any).setStyle(ButtonStyle.Danger)
                        );
                    } else if (component.type === 2) {
                        updatedRow.addComponents(ButtonBuilder.from(component as any));
                    }
                }
                return updatedRow;
            });

            await message.edit({ components: rows });
            console.log('[REPORTE] Botón del panel existente actualizado a rojo.');
        } catch (error) {
            console.error('[REPORTE] No se pudo actualizar el botón existente:', error);
        }
    })();
});

// =====================================================
// ENRUTADOR MAESTRO DE INTERACCIONES
// =====================================================

client.on(
    'interactionCreate',
    async (interaction: Interaction) => {
        const user = interaction.user.tag;

        const type = interaction.isChatInputCommand()
            ? `Slash Command: /${interaction.commandName}`
            : interaction.isButton()
                ? `Botón: ${interaction.customId}`
                : interaction.isStringSelectMenu()
                    ? `Menú desplegable: ${interaction.customId}`
                    : 'Otra interacción';

        console.log(
            `[Interacción recibida] Usuario: ${user} | Tipo: ${type}`
        );

        try {
            await handleGlobalInteraction(
                interaction,
                client
            );
        } catch (error) {
            console.error(
                'Error dentro de handleGlobalInteraction:',
                error
            );
        }
    }
);

// =====================================================
// REACCIONES DE ENCUESTAS
// =====================================================

client.on('messageReactionAdd', async (reaction, user) => {
    try {
        await handleEncuestaReactionAdd(reaction, user);
    } catch (error) {
        console.error(
            'Error procesando reacción de encuesta:',
            error
        );
    }
});

// =====================================================
// INICIO DE SESIÓN DE DISCORD
// =====================================================

console.log(
    '🔄 [Discord] Intentando conectar el cliente...'
);

if (!process.env.DISCORD_TOKEN) {
    console.error(
        '❌ No se ha encontrado la variable DISCORD_TOKEN.'
    );
} else {
    client.login(process.env.DISCORD_TOKEN)
        .then(() => {
            console.log(
                '✅ [Discord] Inicio de sesión completado.'
            );
        })
        .catch((error) => {
            console.error(
                '❌ Error al iniciar sesión en Discord:',
                error
            );
        });
}
