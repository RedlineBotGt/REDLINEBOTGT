import {
    SlashCommandBuilder,
    ChatInputCommandInteraction,
    PermissionFlagsBits,
    Role
} from 'discord.js';
import { saveNicknameConfig } from '../dashadmin/nickname/nicknamemanager';

export const data = new SlashCommandBuilder()
    .setName('configurar-apodos')
    .setDescription('Configura los roles que activan los prefijos de apodo en este servidor')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addRoleOption(option =>
        option.setName('admin')
            .setDescription('Rol que recibirá el prefijo Admin |')
            .setRequired(true))
    .addRoleOption(option =>
        option.setName('staff')
            .setDescription('Rol que recibirá el prefijo Staff |')
            .setRequired(true))
    .addRoleOption(option =>
        option.setName('comisario')
            .setDescription('Rol que recibirá el prefijo Comisario |')
            .setRequired(true));

export async function execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
        await interaction.reply({ content: '❌ Este comando solo funciona dentro de un servidor.', ephemeral: true });
        return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        await interaction.reply({ content: '❌ Solo un administrador puede configurar estos roles.', ephemeral: true });
        return;
    }

    const adminRole = interaction.options.getRole('admin', true) as Role;
    const staffRole = interaction.options.getRole('staff', true) as Role;
    const comisarioRole = interaction.options.getRole('comisario', true) as Role;

    const selectedIds = [adminRole.id, staffRole.id, comisarioRole.id];
    if (new Set(selectedIds).size !== selectedIds.length) {
        await interaction.reply({ content: '❌ Debes seleccionar tres roles distintos.', ephemeral: true });
        return;
    }

    await saveNicknameConfig({
        guildId: interaction.guild.id,
        adminRoleId: adminRole.id,
        staffRoleId: staffRole.id,
        comisarioRoleId: comisarioRole.id
    });

    await interaction.reply({
        content:
            '✅ **Configuración de apodos guardada para este servidor.**\n' +
            `• Admin: ${adminRole}\n• Staff: ${staffRole}\n• Comisario: ${comisarioRole}\n\n` +
            'Prioridad: Admin > Staff > Comisario. Al retirar todos esos roles, se quitará el prefijo.',
        ephemeral: true
    });
}
