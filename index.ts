import * as Sentry from '@sentry/node';
import { Client as DiscordClient, Events, GatewayIntentBits, PermissionFlagsBits, TextChannel, Guild } from 'discord.js'
import dbConnect from './components/database'
import GuildModel from './models/Guild'
import { HelpMessage } from './commands/help'
import PromoteNewJob from './components/promoteNewJob'
import GetDefaultChannel from './components/getDefaultChannel'
import WelcomeMessage from './components/formatting/welcome'
import notifyWebhook from './components/notifyWebhook'
import guildsTable from './components/guildsTable'
import badgeN from './components/badgen'
import AttachCommandHandler from './commands/index';
import DMAdmin from './components/dmAdminThatBotIsNotWellConfigured';
import registerGlobalCommands from './components/registerCommands';
import { migrateLegacyGuildCommands, migrateLegacyGuildCommandsForGuild } from './components/migrateLegacyGuildCommands';

import Rollbar from 'rollbar'
if (process.env.ROLLBAR_TOKEN) {
  const rollbar = new Rollbar({
    accessToken: process.env.ROLLBAR_TOKEN,
    captureUncaught: true,
    captureUnhandledRejections: true,
  })
}

import express from 'express'
const PORT = process.env.PORT || 3000
const server = express()
import bodyParser from 'body-parser'
server.use(bodyParser.urlencoded({ extended: true }))
server.use(bodyParser.json())
server.use(bodyParser.raw())

export default async function main() {
  console.log('Starting bot...')

  await dbConnect
  try {
    const bot = new DiscordClient({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages] })
    let globalCommandsRegistered = false;
    AttachCommandHandler(bot);
    bot.on('error', err => {
      console.error('Discord client error', err)
      Sentry.captureException(err);
    });

    bot.on('messageCreate', async message => {
      if (
        message.content.includes('set channel') &&
        message.mentions.users.has(process.env.BOT_ID as string) &&
        message.member?.permissions.has(PermissionFlagsBits.Administrator)
      ) {
        const guildId = message.guild?.id
        const channelId = message.content.includes('<#') ? message.content.split('<#')[1].replace('>', '') : false
        if (channelId) {
          try {
            const textChannel = bot.channels.cache.get(channelId) as TextChannel
            await textChannel.send(`👋 Hello everybody! I'll be sharing latest jobs in this channel!`)
            await GuildModel.updateOne({ id: guildId }, { channelId }, { new: true, upsert: true })
            message.reply(`✅ I'll now be sharing latest jobs in <#${channelId}> only.`)
          } catch (err) {
            Sentry.captureException(err);
            message.reply(`❌ Ooops. Please give me permission to **Send Messages** in <#${channelId}> and try again!`)
          }
        } else {
          message.reply(`Please tag a channel where you'd like me to share latest jobs.`)
        }
        return
      }

      if (message.content.includes('help') && message.mentions.users.has(process.env.BOT_ID as string)) {
        HelpMessage(message, bot)
        return
      }
    })

    bot.once(Events.ClientReady, async () => {
      console.log(`Logged in as ${bot.user!.tag}!`)
      globalCommandsRegistered = false;
      try {
        await registerGlobalCommands();
        globalCommandsRegistered = true;
      } catch (err) {
        console.error('Global command deployment failed; legacy guild commands will not be migrated.', err);
        Sentry.captureException(err);
      }

      let totalAudience = 0
      // Fetch all guilds in pages of 200 (Discord API max)
      const allGuilds = new Map<string, Guild>()
      let after: string | undefined = undefined
      while (true) {
        const batch = (await bot.guilds.fetch(after ? { limit: 200, after } : { limit: 200 }).catch(err => {
          console.error(err)
          Sentry.captureException(err);
        })) as
          | Map<string, Guild>
          | undefined

        if (!batch?.size) break
        batch.forEach(g => allGuilds.set(g.id, g))
        if (batch.size < 200) break // fetched last page
        after = [...batch.keys()].pop()
      }

      for (const guild of bot.guilds.cache.values()) {
        const defaultChannel = GetDefaultChannel(guild)
        console.log(guild.memberCount, '\t', guild.name, '\t', '#' + defaultChannel?.name, '(' + defaultChannel?.id + ')') // prettier-ignore
        totalAudience += guild?.memberCount || 0
      }
      console.log(`^ Live in ${allGuilds.size} guild(s). ${totalAudience} total audience.`)

      if (globalCommandsRegistered) {
        migrateLegacyGuildCommands(bot).catch(err => {
          console.error('Guild command migration stopped unexpectedly.', err);
          Sentry.captureException(err);
        });
      }
    })

    bot.on('guildCreate', async (guild: Guild) => {
      console.log(`Guild created: ${guild.name} (${guild.memberCount})`)
      if (globalCommandsRegistered) {
        migrateLegacyGuildCommandsForGuild(guild, true).catch(err => {
          console.error(`Guild command migration failed after guild create: guild=${guild.id}`, err);
        });
      }
      await notifyWebhook(guild)
      const defaultChannel = await GetDefaultChannel(guild)
      if (defaultChannel) {
        await defaultChannel?.send(WelcomeMessage(guild))
        console.log(`Welcome message sent: ${guild.name} (${guild.memberCount})`)
      } else {
        await DMAdmin(bot, guild)
        console.warn(`No default channel found: ${guild.name} (${guild.id}), members=${guild.memberCount}`)
      }
    })
    bot.on('guildDelete', (guild: Guild) => {
      console.log(`Guild deleted: id=${guild.id} available=${guild.available}${guild.name ? ` name=${guild.name}` : ''}`);
    });

    console.log('Discord login: STARTING...')
    bot
      .login(process.env.BOT_TOKEN)
      .catch(err => {
        console.error('Discord login: ERROR', err)
        Sentry.captureException(err);
      })
      .then(() => {
        console.log('Discord login: DONE')
      });

    server.all('/new-job', (req, res) => {
      const newJob = { ...req.body, ...req.query }
      PromoteNewJob(newJob, bot).catch(err => {
        console.error('Failed to promote new job', err)
        Sentry.captureException(err);
      });
      res.status(200).send(newJob)
    })

    server.all('/', (req, res) => res.status(200).send('OK'))
    server.all('/_health', (req, res) => res.status(200).send('OK'))

    server.all('/channels', (req, res) => {
      guildsTable(req, res, bot).catch(err => {
        console.error('Failed to load channels', err);
        Sentry.captureException(err);
        if (!res.headersSent) res.status(500).send('Internal Server Error');
      });
    });
    server.all('/badgen/:type', (req, res) => {
      badgeN(req, res, bot).catch(err => {
        console.error('Failed to load badge', err);
        Sentry.captureException(err);
        if (!res.headersSent) res.status(500).send('Internal Server Error');
      });
    });

    if (process.env.SENTRY_DSN) Sentry.setupExpressErrorHandler(server);

    const serverInstance = server.listen(PORT, () => console.log(`Server started on ${PORT}.`))

    async function graceFullShutDown() {
      serverInstance.close(() => console.warn('HTTP server closed'))
      await bot.destroy()
      await Sentry.flush(2000);
      process.exit(0)
    }
    process.on('SIGTERM', graceFullShutDown)
    process.on('SIGINT', graceFullShutDown)
  } catch (err) {
    console.error(`Couldn't start`, err)
    Sentry.captureException(err);
    await Sentry.flush(2000);
    process.exit(1)
  }
}

main()
