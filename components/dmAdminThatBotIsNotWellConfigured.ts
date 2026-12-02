import { Client, DiscordAPIError, Guild } from 'discord.js'
import * as Sentry from '@sentry/node';
import GuildModel from '../models/Guild'
import { WelcomeDM } from './formatting/welcome'

// Discord refuses the DM for reasons outside our control; not worth a Sentry event.
// 50007: owner has DMs closed / blocked the bot. 50278: no mutual guilds with the owner.
const UNDELIVERABLE_DM_CODES = new Set<number | string>([50007, 50278])

// Don't nag the owner on every job post while the server stays misconfigured.
export const ADMIN_DM_INTERVAL_MS = 14 * 24 * 60 * 60 * 1000

/** DMs the server owner. Returns true if the DM was delivered. */
export default async function DMAdmin(client: Client, guild: Guild, message?: string): Promise<boolean> {
  try {
    const adminUser = await client.users.fetch(guild.ownerId)
    await adminUser.send(message || WelcomeDM(guild))
    console.warn(`DMed to admin of ${guild.name}`)
    return true
  } catch (err) {
    if (err instanceof DiscordAPIError && UNDELIVERABLE_DM_CODES.has(err.code)) {
      console.warn(`Cannot DM owner of ${guild.name} (${guild.id}): ${err.message} (${err.code})`)
      return false
    }
    console.error(`Failed to DM admins of ${guild.name}`, err)
    Sentry.captureException(err);
    return false
  }
}

/**
 * DMs the owner setup instructions, at most once per ADMIN_DM_INTERVAL_MS per guild.
 * The attempt is recorded even if Discord refuses the DM, so we don't retry on every job.
 */
export async function DMAdminIfDue(client: Client, guild: Guild, now = new Date()): Promise<boolean> {
  const config = await GuildModel.findOne({ id: guild.id })
  const last = config?.adminNotifiedAt ? new Date(config.adminNotifiedAt as any).getTime() : 0
  if (now.getTime() - last < ADMIN_DM_INTERVAL_MS) return false

  await GuildModel.updateOne({ id: guild.id }, { adminNotifiedAt: now }, { upsert: true })
  return DMAdmin(client, guild)
}
