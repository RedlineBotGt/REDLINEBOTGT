import { Client, GuildMember } from 'discord.js';
import { MongoClient } from 'mongodb';

type NicknameConfig = {
    guildId: string;
    adminRoleId: string;
    staffRoleId: string;
    comisarioRoleId: string;
};

const uri =
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.DATABASE_URL ||
    process.env.MONGO_URL;

let mongoClient: MongoClient | null = null;
let configCollection: any = null;

async function getConfigCollection() {
    if (!uri) throw new Error('No se encontró una variable de conexión de MongoDB.');
    if (!mongoClient) {
        mongoClient = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
        await mongoClient.connect();
        configCollection = mongoClient.db('redline_bot').collection('nickname_configs');
        console.log('✅ [NicknameSystem] Conectado a MongoDB.');
    }
    return configCollection;
}

const PREFIXES = {
    admin: 'Admin | ',
    staff: 'Staff | ',
    comisario: 'Comisario | '
};

const LEGACY_ROLE_IDS = {
    admin: '1553478496343429150',
    staff: '1555295354377998408',
    comisario: '1553479676704592022'
};

const allPrefixes = Object.values(PREFIXES);

async function getGuildConfig(member: GuildMember): Promise<NicknameConfig | null> {
    const collection = await getConfigCollection();
    const saved = await collection.findOne({ guildId: member.guild.id }) as NicknameConfig | null;
    if (saved) return saved;

    // Compatibilidad: conserva la configuración antigua en el servidor REDLINE
    // mientras se configura explícitamente cualquier otro servidor.
    const hasLegacyRoles = Object.values(LEGACY_ROLE_IDS).some(id => member.guild.roles.cache.has(id));
    if (hasLegacyRoles) {
        return {
            guildId: member.guild.id,
            adminRoleId: LEGACY_ROLE_IDS.admin,
            staffRoleId: LEGACY_ROLE_IDS.staff,
            comisarioRoleId: LEGACY_ROLE_IDS.comisario
        };
    }

    return null;
}

/**
 * Guarda los roles de prefijo de un servidor concreto.
 */
export async function saveNicknameConfig(config: NicknameConfig) {
    const collection = await getConfigCollection();
    await collection.updateOne(
        { guildId: config.guildId },
        { $set: config },
        { upsert: true }
    );
}

/**
 * Aplica o retira el prefijo según los roles configurados para cada servidor.
 */
export function setupNicknameSystem(client: Client) {
    client.on('guildMemberUpdate', async (oldMember, newMember) => {
        try {
            const oldMemberObj = oldMember as GuildMember;
            const newMemberObj = newMember as GuildMember;
            const config = await getGuildConfig(newMemberObj);
            if (!config) return;

            const roleIds = [
                config.adminRoleId,
                config.staffRoleId,
                config.comisarioRoleId
            ];

            const oldRoles = oldMemberObj.roles.cache;
            const newRoles = newMemberObj.roles.cache;
            const rolesChanged = roleIds.some(id => oldRoles.has(id) !== newRoles.has(id));
            if (!rolesChanged) return;

            let targetPrefix = '';
            if (newRoles.has(config.adminRoleId)) {
                targetPrefix = PREFIXES.admin;
            } else if (newRoles.has(config.staffRoleId)) {
                targetPrefix = PREFIXES.staff;
            } else if (newRoles.has(config.comisarioRoleId)) {
                targetPrefix = PREFIXES.comisario;
            }

            const currentNick = newMemberObj.nickname || newMemberObj.user.username;
            let baseName = currentNick;
            for (const prefix of allPrefixes) {
                if (baseName.startsWith(prefix)) {
                    baseName = baseName.slice(prefix.length);
                    break;
                }
            }

            const desiredNick = targetPrefix
                ? `${targetPrefix}${baseName}`
                : baseName;

            if (currentNick === desiredNick) return;

            const maxBaseLength = Math.max(0, 32 - targetPrefix.length);
            const finalNick = targetPrefix
                ? `${targetPrefix}${baseName.slice(0, maxBaseLength)}`
                : baseName.slice(0, 32);

            await newMemberObj.setNickname(finalNick);
            console.log(`✨ [NicknameSystem] Apodo actualizado para ${newMemberObj.user.tag}: "${finalNick}"`);
        } catch (error) {
            console.error(`❌ [NicknameSystem] Error al actualizar el apodo de ${newMember?.user?.tag || 'usuario'}:`, error);
        }
    });

    console.log('🏷️ [NicknameSystem] Sistema de apodos automáticos iniciado.');
}
