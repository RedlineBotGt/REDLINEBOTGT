import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  StringSelectMenuInteraction,
  ButtonInteraction,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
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

async function buildEloEmbed(selected: typeof OPTIONS[number]): Promise<EmbedBuilder | null> {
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

  if (rows.length === 0) return null;

  const formattedRows = rows.map((row, index) => {
    const number = Number(row.variation.replace(',', '.'));
    const variation = row.variation === ''
      ? '—'
      : Number.isFinite(number)
        ? `${number > 0 ? '+' : ''}${number}`
        : row.variation;

    return {
      position: String(index + 1),
      pilot: row.pilot,
      variation,
      elo: row.elo || '—'
    };
  });

  // Mismo formato monoespaciado que la clasificación anterior: POS | PILOTO | VAR | ELO.
  const posWidth = Math.max(3, String(formattedRows.length).length);
  const pilotWidth = Math.max(6, ...formattedRows.map(row => row.pilot.length));
  const varWidth = Math.max(3, ...formattedRows.map(row => row.variation.length));
  const eloTitle = selected.value === 'final'
    ? 'ELO FINAL'
    : `ELO ${selected.label.toUpperCase()}`;

  const header = `${'POS'.padStart(posWidth)} ${'PILOTO'.padEnd(pilotWidth)} ${'VAR'.padStart(varWidth)} ${eloTitle}`;
  const lines = formattedRows.map(row =>
    `${row.position.padStart(posWidth)} ${row.pilot.padEnd(pilotWidth)} ${row.variation.padStart(varWidth)} ${row.elo.padStart(eloTitle.length)}`
  );

  const embed = new EmbedBuilder()
    .setColor(0xD71920)
    .setTitle(`🏆 ELO | ${selected.label.toUpperCase()}`)
    .setDescription(['```text', header, ...lines, '```'].join('\n'))
    .setFooter({ text: 'REDLINE GT • Clasificación ELO' })
    .setTimestamp();

  return embed;
}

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
  if (interaction.customId !== 'elo_select_jornada') return false;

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

    const embed = await buildEloEmbed(selected);

    if (!embed) {
      await interaction.editReply({
        content: `⚠️ No hay datos disponibles para **${selected.label}** en la hoja ${ELO_SHEET}.`,
        embeds: [],
        components: []
      });
      return true;
    }

    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`elo_publish_yes:${selected.value}`)
        .setLabel('Sí, publicar')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('elo_publish_no')
        .setLabel('No')
        .setStyle(ButtonStyle.Secondary)
    );

    await interaction.editReply({
      content: '¿Quieres publicar esta clasificación en el canal?',
      embeds: [embed],
      components: [buttons]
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

export async function handleEloPublishButton(
  interaction: ButtonInteraction
): Promise<boolean> {
  if (interaction.customId === 'elo_publish_no') {
    await interaction.update({
      content: 'Consulta finalizada. No se ha publicado.',
      embeds: [],
      components: []
    });
    return true;
  }

  if (!interaction.customId.startsWith('elo_publish_yes:')) return false;

  const selectedValue = interaction.customId.split(':')[1];
  const selected = OPTIONS.find(option => option.value === selectedValue);

  if (!selected) {
    await interaction.update({
      content: '❌ La selección ya no es válida.',
      embeds: [],
      components: []
    });
    return true;
  }

  await interaction.deferUpdate();

  try {
    const embed = await buildEloEmbed(selected);

    if (!embed) {
      await interaction.editReply({
        content: '⚠️ No hay datos disponibles para publicar.',
        embeds: [],
        components: []
      });
      return true;
    }

    if (!interaction.channel || !('send' in interaction.channel)) {
      await interaction.editReply({
        content: '❌ No se puede publicar en este canal.',
        embeds: [],
        components: []
      });
      return true;
    }

    await interaction.channel.send({ embeds: [embed] });
    await interaction.editReply({
      content: '✅ Clasificación publicada en el canal.',
      embeds: [],
      components: []
    });
  } catch (error) {
    console.error('[ELO] Error al publicar la clasificación:', error);
    await interaction.editReply({
      content: '❌ No se pudo publicar la clasificación.',
      embeds: [],
      components: []
    });
  }

  return true;
}
