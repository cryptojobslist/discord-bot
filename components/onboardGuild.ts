import { Client, DiscordAPIError, Guild, GuildBasedChannel, NewsChannel, TextChannel } from 'discord.js'
import * as Sentry from '@sentry/node';
import GuildModel from '../models/Guild'
import WelcomeMessage from './formatting/welcome'
import { canSendJobMessages, getJobChannels } from './getDefaultChannel'
import DMAdmin from './dmAdminThatBotIsNotWellConfigured'

// Missing channel / missing access / missing permissions: try the next candidate.
const SKIPPABLE_CODES = new Set<number | string>([10003, 50001, 50013])

/**
 * Runs when the bot joins a server. Sends exactly one welcome:
 * - publicly, in the first channel the bot can actually post in (stops after the first success), or
 * - as a DM to the owner when no channel is writable.
 * The channel used for the welcome becomes the server's job channel unless one is already configured,
 * so jobs always land in that single channel.
 */
export default async function onboardGuild(client: Client, guild: Guild) {
  try {
    // Make sure roles and channel overwrites are fresh before judging permissions.
    const [, , channels] = await Promise.all([
      guild.members.fetchMe({ force: true }),
      guild.roles.fetch(),
      guild.channels.fetch(),
    ])

    const config = await GuildModel.findOne({ id: guild.id })
    const configuredChannelId = config?.channelId as string | undefined
    const candidates: GuildBasedChannel[] = []
    const configured = configuredChannelId ? channels.get(configuredChannelId) : undefined
    if (configured) candidates.push(configured)
    candidates.push(...getJobChannels(channels.values()).filter(c => c.id !== configured?.id))

    let welcomed: TextChannel | NewsChannel | undefined
    for (const channel of candidates) {
      if (!canSendJobMessages(channel)) continue
      try {
        await channel.send(WelcomeMessage(guild, channel.id))
        welcomed = channel
        break
      } catch (err) {
        if (!(err instanceof DiscordAPIError) || !SKIPPABLE_CODES.has(err.code)) throw err
        console.warn(`Welcome: cannot post in ${guild.name} (${guild.id}) #${channel.name}: Discord ${err.code}`)
      }
    }

    const now = new Date()
    if (welcomed) {
      await GuildModel.updateOne(
        { id: guild.id },
        {
          ...(configuredChannelId && channels.has(configuredChannelId) ? {} : { channelId: welcomed.id }),
          welcomedAt: now,
          welcomedVia: 'channel',
          guildName: guild.name,
          members: guild.memberCount,
        },
        { upsert: true }
      )
      console.log(`Welcome message sent: ${guild.name} (${guild.id}) #${welcomed.name}, members=${guild.memberCount}`)
      return
    }

    console.warn(`No writable channel on join: ${guild.name} (${guild.id}), members=${guild.memberCount}; DMing owner.`)
    const delivered = await DMAdmin(client, guild)
    await GuildModel.updateOne(
      { id: guild.id },
      {
        welcomedAt: now,
        welcomedVia: delivered ? 'owner-dm' : 'none',
        adminNotifiedAt: now,
        guildName: guild.name,
        members: guild.memberCount,
      },
      { upsert: true }
    )
  } catch (err) {
    console.error(`Onboarding failed for ${guild.name} (${guild.id})`, err)
    Sentry.captureException(err, { extra: { guildId: guild.id } })
  }
}
