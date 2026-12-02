import { ChannelType, Guild, GuildBasedChannel, NewsChannel, PermissionFlagsBits, TextChannel } from 'discord.js'

export function canSendJobMessages(channel: GuildBasedChannel | null | undefined): channel is TextChannel | NewsChannel {
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return false
  const member = channel.guild.members.me
  return !!member && !!channel.permissionsFor(member)?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
  ])
}

export function getJobChannels(channels: Iterable<GuildBasedChannel | null>): (TextChannel | NewsChannel)[] {
  const priority = (channel: TextChannel | NewsChannel) => {
    if (/job|career|work|opportunit/i.test(channel.name)) return 0
    // The server's "system" channel (where Discord posts join messages) is the closest thing to a main channel.
    if (channel.id === channel.guild.systemChannelId || /general|welcome/i.test(channel.name)) return 1
    return 2
  }

  return [...channels]
    .filter(canSendJobMessages)
    .sort((a, b) => priority(a) - priority(b) || a.rawPosition - b.rawPosition || a.id.localeCompare(b.id))
}

export default function (guild: Guild): TextChannel | NewsChannel | undefined {
  return getJobChannels(guild.channels.cache.values())[0]
}
