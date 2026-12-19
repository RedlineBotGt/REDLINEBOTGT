import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  StringSelectMenuInteraction,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  EmbedBuilder
} from 'discord.js';

import { getSheetData } from '../utils/sheetsService';

const ELO_SHEET = 'elo3';

const OPTIONS = [
  { label: 'Prequalificación 3 (PQ3)', value: 'pq3', variation: 'H', elo: 'I' },
  { label: 'Jornada 1', value: 'j1', variation: 'O', elo: 'P' },
  { label: 'Jornada 2', value: 'j2', variation: 'V', elo: 'W' },
  { label: 'Jornada 3', value: 'j3', variation: 'AC', elo: 'AD' },
  { label: 'Jornada 4', value: 'j4', variation: 'AJ', elo: 'AK' },
  { label: 'Jornada 5', value: 'j5', variation: 'AQ', elo: 'AR' },
  { label: 'Jornada 6', value: 'j6', variation: 'AX', elo: 'AY' },
  { label: 'Jornada 7', value: 'j7', variation: 'BE', elo: 'BF' },
  { label: 'Jornada 8', value: 'j8', variation: 'BL', elo: 'BM' },
  { label: 'ELO final', value: 'final', variation: 'BO', elo: 'BP' }
] as const;

export const data = new SlashCommandBuilder()
  .setName('elo')
  .setDescription('Consulta la variación y el ELO de cada jornada');

export async function execute(interaction: ChatInputCommandInteraction) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('elo_select_jornada')
    .setPlaceholder('Selecciona una jornada')
    .addOptions(
      OPTIONS.map(option => ({
        label: option.label,
        value: option.value
      }))
    );

  const row = new ActionRowBuilder<StringSelectMenuBuilder>()
    .addComponents(menu);

  await interaction.reply({
    content: '🏁 **CONSULTA DE ELO**\nSelecciona la jornada que quieres consultar:',
    components: [row],
    ephemeral: true
  });
}

export async function handleEloSelectMenu(
  interaction: StringSelectMenuInteraction
): Promise<boolean> {
  if (interaction.customId !== 'elo_select_jornada') {
    return false;
  }

  await interaction.deferUpdate();

  try {
    const selected = OPTIONS.find(option => option.value === interaction.values[0]);

    if (!selected) {
      await interaction.editReply({
        content: '❌ La jornada seleccionada no es válida.',
        embeds: [],
        components: []
      });
      return true;
    }

    const [names, values] = await Promise.all([
      getSheetData(`${ELO_SHEET}!A2:A`),
      getSheetData(`${ELO_SHEET}!${selected.variation}2:${selected.elo}`)
    ]);

    const rows = (names || [])
      .map((row, index) => {
        const pilot = String(row[0] ?? '').trim();
        const variation = String(values?.[index]?.[0] ?? '').trim();
        const elo = String(values?.[index]?.[1] ?? '').trim();

        return { pilot, variation, elo };
      })
      .filter(row => row.pilot !== '' && (row.variation !== '' || row.elo !== ''))
      .sort((a, b) => {
        const eloA = Number(a.elo.replace(',', '.')) || 0;
        const eloB = Number(b.elo.replace(',', '.')) || 0;
        return eloB - eloA;
      });

    if (rows.length === 0) {
      await interaction.editReply({
        content: `⚠️ No hay datos disponibles para **${selected.label}** en la hoja ${ELO_SHEET}.`,
        embeds: [],
        components: []
      });
      return true;
    }

    const lines = [
      `${'POS'.padEnd(4)}${'PILOTO'.padEnd(19)}${'VAR'.padStart(6)}${'ELO'.padStart(7)}`,
      ...rows.map((row, index) => {
        const variationNumber = Number(row.variation.replace(',', '.'));
        const variation = row.variation === ''
          ? '—'
          : Number.isFinite(variationNumber)
            ? `${variationNumber > 0 ? '+' : ''}${variationNumber}`
            : row.variation;
        return `${String(index + 1).padEnd(4)}${row.pilot.slice(0, 18).padEnd(19)}${variation.padStart(6)}${(row.elo || '—').padStart(7)}`;
      })
    ];

    const embed = new EmbedBuilder()
      .setColor(0xD71920)
      .setTitle(`🏆 ELO | ${selected.label.toUpperCase()}`)
      .setDescription(['```text', ...lines, '```'].join('\n'))
      .setFooter({ text: 'REDLINE GT • Clasificación ELO' })
      .setTimestamp();

    await interaction.editReply({
      content: '',
      embeds: [embed],
      components: []
    });

  } catch (error) {
    console.error('[ELO] Error al consultar la jornada:', error);
    await interaction.editReply({
      content: '❌ Error al obtener los datos de ELO de Google Sheets.',
      embeds: [],
      components: []
    });
  }

  return true;
}
