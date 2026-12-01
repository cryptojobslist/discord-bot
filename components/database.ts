import mongoose from 'mongoose'
import ConnectionString from 'mongodb-connection-string-url'
import * as Sentry from '@sentry/node';

mongoose.set('strictQuery', true);

// The bot must always authenticate as this MongoDB user, so its sessions are attributable
// in server logs. Override with MONGO_USERNAME only when the deployment uses another user.
export const MONGO_USERNAME = process.env.MONGO_USERNAME || 'cjl_bot_user'
// Identifies this client in MongoDB logs, currentOp and connection metrics.
export const MONGO_APP_NAME = 'cjl-discord-bot'

export function getConnectionConfig(mongoUrl: string | undefined) {
  if (!mongoUrl) throw new Error('MONGO_URL is required.')

  const connectionString = new ConnectionString(mongoUrl)
  const urlUsername = decodeURIComponent(connectionString.username)
  if (urlUsername && urlUsername !== MONGO_USERNAME) {
    throw new Error(
      `MONGO_URL authenticates as "${urlUsername}", but the bot must connect as "${MONGO_USERNAME}". ` +
        'Fix MONGO_URL or set MONGO_USERNAME.'
    )
  }
  const password = process.env.MONGO_PASSWORD || decodeURIComponent(connectionString.password)
  if (!password) throw new Error(`No password for MongoDB user "${MONGO_USERNAME}" in MONGO_URL or MONGO_PASSWORD.`)

  // Credentials are passed explicitly below instead of through the URL.
  connectionString.username = ''
  connectionString.password = ''
  return {
    uri: connectionString.toString(),
    hosts: connectionString.hosts.join(','),
    options: {
      auth: { username: MONGO_USERNAME, password },
      appName: MONGO_APP_NAME,
    },
  }
}

async function dbConnect() {
  // check if we have a connection to the database or if it's currently
  // connecting or disconnecting (readyState 1, 2 and 3)
  if (mongoose.connection.readyState >= 1) return
  try {
    const { uri, hosts, options } = getConnectionConfig(process.env.MONGO_URL)
    console.log(`Connecting to ${process.env.NODE_ENV} database at ${hosts} as ${MONGO_USERNAME} (appName ${MONGO_APP_NAME})...`)
    await mongoose.connect(uri, options)
    console.log(`Connected to the database as ${MONGO_USERNAME}.`)
  } catch (err) {
    console.error(`Couldn't connect to database`, err)
    Sentry.captureException(err);
    return undefined
  }
}

let connectionPromise = dbConnect()

export default connectionPromise
