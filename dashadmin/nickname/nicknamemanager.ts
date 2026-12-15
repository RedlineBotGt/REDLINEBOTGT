import { Client, GuildMember } from 'discord.js';

const PREFIXES = {
    admin: 'Admin | ',
    staff: 'Staff | ',
    comisario: 'Comisario | '
};

const ROLE_NAMES = {
    admin: ['admin'],
    staff: ['staff'],
    comisario: ['comisario']
};

function normalizeRoleName(name: string): string {
    return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

function hasNamedRole(member: GuildMember, names: string[]): boolean {
    const expected = names.map(normalizeRoleName);
    return member.roles.cache.some(role => expected.includes(normalizeRoleName(role.name)));
}

/**
 * Actualiza el apodo automáticamente al recibir o perder los roles
 * Admin, Staff o Comisario. Los nombres de rol se detectan en cada servidor,
 * por lo que no depende de IDs ni requiere configuración manual.
 */
export function setupNicknameSystem(client: Client) {
    client.on('guildMemberUpdate', async (oldMember, newMember) => {
        try {
            const oldMemberObj = oldMember as GuildMember;
            const newMemberObj = newMember as GuildMember;

            const relevantNames = [
                ...ROLE_NAMES.admin,
                ...ROLE_NAMES.staff,
                ...ROLE_NAMES.comisario
            ];

            const oldRelevant = relevantNames.some(name =>
                hasNamedRole(oldMemberObj, [name])
            );
            const newRelevant = relevantNames.some(name =>
                hasNamedRole(newMemberObj, [name])
            );

            // No actuar si el cambio no afecta a los roles que gestionan el apodo.
            const oldRoleState = relevantNames.map(name => hasNamedRole(oldMemberObj, [name])).join('|');
            const newRoleState = relevantNames.map(name => hasNamedRole(newMemberObj, [name])).join('|');
            if (oldRoleState === newRoleState && oldRelevant === newRelevant) return;

            let targetPrefix = '';
            if (hasNamedRole(newMemberObj, ROLE_NAMES.admin)) {
                targetPrefix = PREFIXES.admin;
            } else if (hasNamedRole(newMemberObj, ROLE_NAMES.staff)) {
                targetPrefix = PREFIXES.staff;
            } else if (hasNamedRole(newMemberObj, ROLE_NAMES.comisario)) {
                targetPrefix = PREFIXES.comisario;
            }

            const currentNick = newMemberObj.nickname || newMemberObj.user.username;
            let baseName = currentNick;
            for (const prefix of Object.values(PREFIXES)) {
                if (baseName.startsWith(prefix)) {
                    baseName = baseName.slice(prefix.length);
                    break;
                }
            }

            const desiredNick = targetPrefix
                ? `${targetPrefix}${baseName}`
                : baseName === newMemberObj.user.username
                    ? null
                    : baseName;

            if ((newMemberObj.nickname ?? null) === desiredNick) return;

            const maxBaseLength = Math.max(0, 32 - targetPrefix.length);
            const finalNick = targetPrefix
                ? `${targetPrefix}${baseName.slice(0, maxBaseLength)}`
                : desiredNick === null
                    ? null
                    : baseName.slice(0, 32);

            await newMemberObj.setNickname(finalNick);
            console.log(`✨ [NicknameSystem] Apodo actualizado para ${newMemberObj.user.tag}: "${finalNick ?? newMemberObj.user.username}"`);
        } catch (error) {
            console.error(`❌ [NicknameSystem] Error al actualizar el apodo de ${newMember?.user?.tag || 'usuario'}:`, error);
        }
    });

    console.log('🏷️ [NicknameSystem] Sistema de apodos automáticos por nombre de rol iniciado.');
}
