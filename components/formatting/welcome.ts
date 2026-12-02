import { Guild } from 'discord.js'

const SUPPORT_URL = 'https://cryptojobslist.com/go/discord'
export const INVITE_URL =
  'https://discord.com/oauth2/authorize?client_id=458880791573954570&permissions=2147485696&scope=bot'

function botRoleName(guild: Guild) {
  return guild.members.me?.roles.botRole?.name || guild.members.me?.user.username || 'Crypto Jobs List'
}

function permissionSteps(guild: Guild, heading = '**How to let me post in a channel:**') {
  const role = botRoleName(guild)
  return `
    ${heading}
    • Open the channel → ⚙️ **Edit Channel** → **Permissions**.
    • Add the **${role}** role (or me directly) and allow **View Channel**, **Send Messages** and **Embed Links**.
    • If the channel sits in a private or locked category, check the category's permissions too.
  `
}

/** Posted once, publicly, in the channel the bot picked on join. */
export default function WelcomeMessage(guild: Guild, channelId: string) {
  return `
    👋 Hi! I'm the **Crypto Jobs List** bot. I'll share the latest crypto, web3 and blockchain jobs in <#${channelId}>.

    **Admins — want jobs in a different channel?**
    Run \`/set-channel\` and pick the channel. I'll post only there from then on.
    ${permissionSteps(guild)}
    Type \`/help\` any time. Questions or feedback: <${SUPPORT_URL}>
  `.replace(/^ +/gm, '')
}

/** DMed to the server owner when the bot can't post in any channel. */
export function WelcomeDM(guild: Guild) {
  return `
    👋 Thanks for adding the **Crypto Jobs List** bot to **${guild.name}**!

    I couldn't find a channel in your server where I'm allowed to post, so job posts are **paused** until you set one up:

    **1. Pick a channel** for job posts (e.g. #jobs).
    ${permissionSteps(guild, '**2. Give me access to it:**')}
    **3. Run \`/set-channel\`** in your server (admins only) and choose that channel. I'll confirm there and post only in that channel.

    If \`/set-channel\` doesn't show up, re-add the bot: <${INVITE_URL}>
    Questions? <${SUPPORT_URL}>
  `.replace(/^ +/gm, '')
}
