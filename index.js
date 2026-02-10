// index.js
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField
} = require('discord.js');

const TOKEN = process.env.TOKEN;
if (!TOKEN) {
  console.error('TOKEN não encontrado em process.env.TOKEN. Verifica teu .env / Variables na Railway.');
  process.exit(1);
}

const CHECK_INTERVAL_MS = 30 * 1000;
const TIMEZONE = 'America/Sao_Paulo';
const SEND_HOUR = '18';
const SEND_MINUTE = '00';
const DATA_FILE = path.join(__dirname, 'guildConfigs.json');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// --------------- load/save ----------------
function loadConfigs() {
  try {
    if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify({}, null, 2));
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch (e) {
    console.error('Erro carregando configs', e);
    return {};
  }
}
function saveConfigs(cfg) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(cfg, null, 2));
  } catch (e) {
    console.error('Erro salvando configs', e);
  }
}
let guildConfigs = loadConfigs();

// --------------- time helpers ----------------
function getTodayBRT() {
  const now = new Date();
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const parts = f.formatToParts(now);
  return `${parts.find(p=>p.type==='year').value}-${parts.find(p=>p.type==='month').value}-${parts.find(p=>p.type==='day').value}`;
}
function getHourMinuteBRT() {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat('pt-BR', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false });
  const parts = formatter.formatToParts(now);
  return { hour: parts.find(p=>p.type==='hour').value, minute: parts.find(p=>p.type==='minute').value };
}

// --------------- vars parser ----------------
function parseVars(text, guild, day) {
  if (!text) return text || '';
  const now = new Date();
  const dateFormatter = new Intl.DateTimeFormat('pt-BR', { timeZone: TIMEZONE, dateStyle: 'short' });
  const timeFormatter = new Intl.DateTimeFormat('pt-BR', { timeZone: TIMEZONE, timeStyle: 'short' });
  const memberCount = guild?.memberCount ? guild.memberCount.toString() : '0';
  return text
    .replace(/{server_name}/gi, guild?.name || '')
    .replace(/{day}/gi, (day || 0).toString())
    .replace(/{member_count}/gi, memberCount)
    .replace(/{date}/gi, dateFormatter.format(now))
    .replace(/{time}/gi, timeFormatter.format(now));
}

// --------------- preview embed & components ----------------
function buildPreviewEmbed(cfg = {}, guild) {
  const dayVal = cfg?.day || 0;
  const title = parseVars(cfg?.embed?.title || `{server_name} • Activity Check #{day}`, guild, dayVal);
  const desc = parseVars(cfg?.embed?.description || 'Reaja com ✅ para confirmar atividade.', guild, dayVal);
  const footer = parseVars(cfg?.embed?.footer || guild?.name || '', guild, dayVal);

  const embed = new EmbedBuilder().setTitle(title).setDescription(desc);

  const useIcon = cfg?.useServerIcon !== false;
  const guildIcon = (guild && typeof guild.iconURL === 'function') ? guild.iconURL({ dynamic: true, size: 1024 }) : null;
  if (useIcon && guildIcon) {
    embed.setAuthor({ name: guild.name, iconURL: guildIcon });
    embed.setThumbnail(guildIcon);
    embed.setFooter({ text: footer, iconURL: guild.iconURL({ dynamic: true, size: 64 }) || undefined });
  } else {
    embed.setFooter({ text: footer });
  }

  if (cfg?.embed?.thumbnail) embed.setThumbnail(cfg.embed.thumbnail);
  if (cfg?.embed?.image) embed.setImage(cfg.embed.image);
  if (cfg?.embed?.color) {
    try {
      const color = cfg.embed.color;
      if (typeof color === 'string' && color.startsWith('#')) embed.setColor(parseInt(color.replace('#',''), 16));
      else embed.setColor(parseInt(color,10));
    } catch(e){}
  }
  return embed;
}

function makeConfigButtons(guildId, ownerId) {
  // customId structure: action:guildId:ownerId
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`edit_text:${guildId}:${ownerId}`).setLabel('✏️ Editar Texto').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`edit_media:${guildId}:${ownerId}`).setLabel('🖼️ Editar Mídia/Cor').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`toggle_icon:${guildId}:${ownerId}`).setLabel('🔁 Toggle Server Icon').setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`post_preview:${guildId}:${ownerId}`).setLabel('📣 Postar Preview (canal)').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`save_config:${guildId}:${ownerId}`).setLabel('💾 Salvar').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`cancel_config:${guildId}:${ownerId}`).setLabel('✖️ Cancelar').setStyle(ButtonStyle.Danger)
    )
  ];
}

// --------------- send activity ----------------
async function sendActivityForGuild(guildId, { increment = true } = {}) {
  const cfg = guildConfigs[guildId];
  if (!cfg || !cfg.channelId) return { ok:false, err:'no_channel' };

  try {
    const guild = await client.guilds.fetch(guildId);
    const channel = await guild.channels.fetch(cfg.channelId).catch(()=>null);
    if (!channel) return { ok:false, err:'channel_not_found' };

    if (increment) {
      cfg.day = (typeof cfg.day === 'number') ? cfg.day + 1 : (parseInt(cfg.day) || 0) + 1;
      cfg.lastSent = getTodayBRT();
      saveConfigs(guildConfigs);
    }

    const dayVal = cfg.day || 0;
    const titleText = parseVars(cfg.embed?.title || `{server_name} • Activity Check #{day}`, guild, dayVal);
    const descText = parseVars(cfg.embed?.description || 'Reaja com ✅ para confirmar atividade.', guild, dayVal);
    const footerText = parseVars(cfg.embed?.footer || guild.name, guild, dayVal);

    const embed = new EmbedBuilder().setTitle(titleText).setDescription(descText);

    const useServerIcon = cfg.useServerIcon !== false;
    const guildIcon = (guild && typeof guild.iconURL === 'function') ? guild.iconURL({ dynamic: true, size: 1024 }) : null;
    if (useServerIcon && guildIcon) {
      embed.setAuthor({ name: guild.name, iconURL: guildIcon });
      embed.setThumbnail(guildIcon);
      embed.setFooter({ text: footerText, iconURL: guild.iconURL({ dynamic: true, size: 64 }) || undefined });
    } else {
      embed.setFooter({ text: footerText });
    }

    if (cfg.embed?.thumbnail) embed.setThumbnail(cfg.embed.thumbnail);
    if (cfg.embed?.image) embed.setImage(cfg.embed.image);
    if (cfg.embed?.color) {
      try {
        const color = cfg.embed.color;
        if (typeof color === 'string' && color.startsWith('#')) embed.setColor(parseInt(color.replace('#',''),16));
        else embed.setColor(parseInt(color,10));
      } catch(e){}
    }

    const sent = await channel.send({
      content: '@everyone @here',
      embeds: [embed],
      allowedMentions: { parse: ['everyone'] }
    });

    await sent.react('✅').catch(()=>{});
    return { ok:true, msg:sent };
  } catch (err) {
    console.error('Erro enviando activity:', err);
    return { ok:false, err };
  }
}

// --------------- scheduler ----------------
async function schedulerTick() {
  try {
    const { hour, minute } = getHourMinuteBRT();
    if (hour === SEND_HOUR && minute === SEND_MINUTE) {
      const today = getTodayBRT();
      for (const guildId of Object.keys(guildConfigs)) {
        const cfg = guildConfigs[guildId];
        if (!cfg) continue;
        if (cfg.lastSent === today) continue;
        await sendActivityForGuild(guildId, { increment: true });
      }
    }
  } catch(e) {
    console.error('Erro scheduler:', e);
  }
}

// --------------- events & interactions ----------------
client.once('ready', () => {
  console.log(`Ligado como ${client.user.tag}`);
  setInterval(schedulerTick, CHECK_INTERVAL_MS);
});

// Interaction handling
client.on('interactionCreate', async (interaction) => {
  try {
    // ---- slash commands ----
    if (interaction.isCommand()) {
      const { commandName, guildId } = interaction;

      if (commandName === 'config') {
        if (!interaction.guild) return interaction.reply({ content: 'Comando só funciona em servidor.', ephemeral: true });

        const gid = guildId;
        guildConfigs[gid] = guildConfigs[gid] || {};
        const cfg = guildConfigs[gid];

        // if no channel set, default to current channel
        if (!cfg.channelId) cfg.channelId = interaction.channelId;

        // create panel message in the channel (public), but only owner can edit
        const ownerId = interaction.user.id;
        const preview = buildPreviewEmbed(cfg, interaction.guild);
        const components = makeConfigButtons(gid, ownerId);

        // Check bot permissions to post interactive message in this channel
        const botMember = await interaction.guild.members.fetch(client.user.id);
        const botPerms = interaction.channel.permissionsFor ? interaction.channel.permissionsFor(botMember) : null;
        if (!botPerms || !botPerms.has([PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AddReactions])) {
          // still send ephemeral but warn
          await interaction.reply({ content: 'Não tenho permissão pra enviar a mensagem de configuração nesse canal. Dá permissão de Send Messages e Add Reactions e tenta de novo.', ephemeral: true });
          return;
        }

        const panelMsg = await interaction.channel.send({
          content: `Painel de configuração criado por <@${ownerId}> — apenas quem abriu pode editar usando os botões.`,
          embeds: [preview],
          components
        }).catch(err=>{ console.error('Erro enviando painel:', err); });

        if (panelMsg) {
          // store temporary message id & owner so we can update it on edits
          cfg._panel = { channelId: panelMsg.channelId, messageId: panelMsg.id, ownerId };
          saveConfigs(guildConfigs);
          await interaction.reply({ content: 'Painel criado no canal ✅', ephemeral: true });
        } else {
          await interaction.reply({ content: 'Erro ao criar painel no canal (ver logs).', ephemeral: true });
        }
        return;
      }

      if (commandName === 'test') {
        const gid = guildId;
        const cfg = guildConfigs[gid];
        if (!cfg) return interaction.reply({ content: 'Nenhuma config encontrada. Usa /config primeiro.', ephemeral: true });
        const res = await sendActivityForGuild(gid, { increment: false });
        if (res.ok) return interaction.reply({ content: 'Teste enviado no canal configurado (não incrementou).', ephemeral: true });
        else return interaction.reply({ content: `Erro no teste: ${res.err}`, ephemeral: true });
      }

      if (commandName === 'setday') {
        const day = interaction.options.getInteger('day', true);
        const gid = guildId;
        guildConfigs[gid] = guildConfigs[gid] || {};
        guildConfigs[gid].day = day;
        saveConfigs(guildConfigs);
        return interaction.reply({ content: `Day setado pra ${day}`, ephemeral: true });
      }
    }

    // ---- button interactions ----
    if (interaction.isButton()) {
      // customId: action:guildId:ownerId
      const parts = interaction.customId.split(':');
      const action = parts[0];
      const guildId = parts[1];
      const ownerId = parts[2];

      if (!guildId || !ownerId) {
        return interaction.reply({ content: 'Botão inválido.', ephemeral: true });
      }

      // only owner can edit
      if (interaction.user.id !== ownerId) {
        return interaction.reply({ content: 'Só quem abriu o painel pode editar.', ephemeral: true });
      }

      guildConfigs[guildId] = guildConfigs[guildId] || {};
      const cfg = guildConfigs[guildId];

      // EDIT TEXT (modal with title, description, footer)
      if (action === 'edit_text') {
        const modal = new ModalBuilder().setCustomId(`modal_edit_text:${guildId}:${ownerId}`).setTitle('Editar Texto (Título / Descrição / Footer)');

        const titleInput = new TextInputBuilder()
          .setCustomId('title')
          .setLabel('Título')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder(cfg.embed?.title || '{server_name} • Activity Check #{day}');

        const descInput = new TextInputBuilder()
          .setCustomId('description')
          .setLabel('Descrição')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setPlaceholder(cfg.embed?.description || 'Reaja com ✅');

        const footerInput = new TextInputBuilder()
          .setCustomId('footer')
          .setLabel('Footer')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder(cfg.embed?.footer || interaction.guild.name);

        modal.addComponents(
          new ActionRowBuilder().addComponents(titleInput),
          new ActionRowBuilder().addComponents(descInput),
          new ActionRowBuilder().addComponents(footerInput)
        );

        await interaction.showModal(modal);
        return;
      }

      // EDIT MEDIA (thumbnail, image, color) via modal
      if (action === 'edit_media') {
        const modal = new ModalBuilder().setCustomId(`modal_edit_media:${guildId}:${ownerId}`).setTitle('Editar Imagens e Cor (thumbnail / image / color)');

        const thumbInput = new TextInputBuilder()
          .setCustomId('thumbnail')
          .setLabel('Thumbnail (imagem pequena) - URL ou vazio')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder(cfg.embed?.thumbnail || 'https://...');

        const imageInput = new TextInputBuilder()
          .setCustomId('image')
          .setLabel('Imagem grande (URL) - aceita gif')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder(cfg.embed?.image || 'https://...');

        const colorInput = new TextInputBuilder()
          .setCustomId('color')
          .setLabel('Cor (HEX ex: #00A2FF) - ou número')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder(cfg.embed?.color || '#00A2FF');

        modal.addComponents(
          new ActionRowBuilder().addComponents(thumbInput),
          new ActionRowBuilder().addComponents(imageInput),
          new ActionRowBuilder().addComponents(colorInput)
        );

        await interaction.showModal(modal);
        return;
      }

      // TOGGLE ICON
      if (action === 'toggle_icon') {
        cfg.useServerIcon = !(cfg.useServerIcon !== false);
        guildConfigs[guildId] = cfg;
        saveConfigs(guildConfigs);

        // update the panel message if exists
        if (cfg._panel && cfg._panel.channelId && cfg._panel.messageId) {
          try {
            const ch = await client.channels.fetch(cfg._panel.channelId);
            const msg = await ch.messages.fetch(cfg._panel.messageId);
            const preview = buildPreviewEmbed(cfg, await client.guilds.fetch(guildId));
            await msg.edit({ embeds: [preview], components: makeConfigButtons(guildId, cfg._panel.ownerId) });
          } catch(e){ console.error('Erro atualizando painel (toggle):', e); }
        }

        return interaction.reply({ content: `Toggle server icon: ${cfg.useServerIcon ? 'ON' : 'OFF'}`, ephemeral: true });
      }

      // POST PREVIEW: envia o embed pro canal configurado (teste, não incrementa)
      if (action === 'post_preview') {
        const res = await sendActivityForGuild(guildId, { increment: false });
        if (res.ok) {
          return interaction.reply({ content: 'Preview postado no canal configurado.', ephemeral: true });
        } else {
          return interaction.reply({ content: `Erro ao postar preview: ${res.err}`, ephemeral: true });
        }
      }

      // SAVE config (persist)
      if (action === 'save_config') {
        // channel default if missing
        if (!cfg.channelId) cfg.channelId = interaction.channelId;
        saveConfigs(guildConfigs);
        return interaction.reply({ content: 'Config salva ✅', ephemeral: true });
      }

      // CANCEL: remove panel message if exists
      if (action === 'cancel_config') {
        if (cfg._panel && cfg._panel.channelId && cfg._panel.messageId) {
          try {
            const ch = await client.channels.fetch(cfg._panel.channelId);
            await ch.messages.delete(cfg._panel.messageId).catch(()=>{});
          } catch(e){ console.error('Erro deletando painel:', e); }
          delete cfg._panel;
          guildConfigs[guildId] = cfg;
          saveConfigs(guildConfigs);
        }
        return interaction.reply({ content: 'Configuração cancelada e painel removido.', ephemeral: true });
      }

      return interaction.reply({ content: 'Ação desconhecida.', ephemeral: true });
    }

    // ---- modal submit ----
    if (interaction.isModalSubmit()) {
      // customId like modal_edit_text:guildId:ownerId or modal_edit_media:guildId:ownerId
      const raw = interaction.customId;
      if (!raw.startsWith('modal_')) return;
      const [, action, guildId, ownerId] = raw.split(/[_:]/); // e.g. ['modal','edit','text','guild','owner'] -> hacky but we structured as modal_edit_text:guildId:ownerId
      // safer parse:
      // raw = modal_edit_text:123456:ownerid => parts = ['modal','edit','text:123456:ownerid'] ... tricky
      // We actually used: modal_edit_text:gid:ownerId -> splitted by ':' first
      const parts = interaction.customId.split(':'); // ['modal_edit_text','gid','ownerId']
      const modalAction = parts[0]; // 'modal_edit_text'
      const guildId2 = parts[1];
      const ownerId2 = parts[2];
      if (!guildId2 || !ownerId2) {
        return interaction.reply({ content: 'Modal inválido.', ephemeral: true });
      }
      const cfg = guildConfigs[guildId2] || {};
      cfg.embed = cfg.embed || {};

      if (modalAction.startsWith('modal_edit_text')) {
        const title = interaction.fields.getTextInputValue('title') || '';
        const description = interaction.fields.getTextInputValue('description') || '';
        const footer = interaction.fields.getTextInputValue('footer') || '';
        if (title) cfg.embed.title = title;
        if (description) cfg.embed.description = description;
        if (footer) cfg.embed.footer = footer;
      } else if (modalAction.startsWith('modal_edit_media')) {
        const thumbnail = interaction.fields.getTextInputValue('thumbnail') || '';
        const image = interaction.fields.getTextInputValue('image') || '';
        const color = interaction.fields.getTextInputValue('color') || '';
        if (thumbnail) cfg.embed.thumbnail = thumbnail;
        else cfg.embed.thumbnail = cfg.embed.thumbnail || undefined;
        if (image) cfg.embed.image = image;
        else cfg.embed.image = cfg.embed.image || undefined;
        if (color) cfg.embed.color = color;
        else cfg.embed.color = cfg.embed.color || undefined;
      }

      guildConfigs[guildId2] = cfg;
      saveConfigs(guildConfigs);

      // update panel message if exists
      if (cfg._panel && cfg._panel.channelId && cfg._panel.messageId) {
        try {
          const ch = await client.channels.fetch(cfg._panel.channelId);
          const msg = await ch.messages.fetch(cfg._panel.messageId);
          const preview = buildPreviewEmbed(cfg, await client.guilds.fetch(guildId2));
          await msg.edit({ embeds: [preview], components: makeConfigButtons(guildId2, cfg._panel.ownerId) });
        } catch(e){ console.error('Erro atualizando painel (modal submit):', e); }
      }

      return interaction.reply({ content: 'Atualizado — preview atualizado no painel.', ephemeral: true });
    }

  } catch (err) {
    console.error('Erro no interactionCreate:', err);
    try {
      if (interaction && !interaction.replied) await interaction.reply({ content: 'Erro interno ao processar interação.', ephemeral: true });
    } catch(e){}
  }
});

client.login(TOKEN);
