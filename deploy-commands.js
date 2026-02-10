// deploy-commands.js
require('dotenv').config();
const { REST } = require('@discordjs/rest');
const { Routes } = require('discord-api-types/v10');

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || null;

if (!TOKEN || !CLIENT_ID) {
  console.error('Faltando TOKEN ou CLIENT_ID nas env vars.');
  process.exit(1);
}

const commands = [
  {
    name: 'config',
    description: 'Abrir painel interativo para configurar o Activity embed (preview público + botões)'
  },
  {
    name: 'test',
    description: 'Envia o activity check de teste (NÃO incrementa)'
  },
  {
    name: 'setday',
    description: 'Seta o day manualmente',
    options: [
      { name: 'day', description: 'Número do day', type: 4, required: true }
    ]
  }
];

const rest = new REST({ version: '10' }).setToken(TOKEN);

(async () => {
  try {
    console.log('Registrando comandos...');
    if (GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
      console.log('Comandos registrados no GUILD (dev).');
    } else {
      await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
      console.log('Comandos registrados globalmente (pode levar tempo).');
    }
    console.log('Feito.');
  } catch (err) {
    console.error('Erro ao registrar comandos:', err);
  }
})();
