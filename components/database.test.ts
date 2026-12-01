import { getConnectionConfig, MONGO_APP_NAME, MONGO_USERNAME } from './database'

jest.mock('mongoose', () => ({ set: jest.fn(), connection: { readyState: 1 }, connect: jest.fn() }))

describe('getConnectionConfig', () => {
  const OLD_ENV = process.env
  beforeEach(() => {
    process.env = { ...OLD_ENV }
    delete process.env.MONGO_PASSWORD
  })
  afterAll(() => {
    process.env = OLD_ENV
  })

  it('passes the username explicitly and strips credentials from the URI', () => {
    const config = getConnectionConfig(
      `mongodb://${MONGO_USERNAME}:p%40ss@h1:1,h2:2/cjl?replicaSet=rs0&authSource=admin`
    )
    expect(config.options).toEqual({ auth: { username: 'cjl_bot_user', password: 'p@ss' }, appName: MONGO_APP_NAME })
    expect(config.uri).toBe('mongodb://h1:1,h2:2/cjl?replicaSet=rs0&authSource=admin')
    expect(config.hosts).toBe('h1:1,h2:2')
  })

  it('rejects a MONGO_URL for a different user', () => {
    expect(() => getConnectionConfig('mongodb+srv://someone-else:pw@cluster.example.net/db')).toThrow(
      'MONGO_URL authenticates as "someone-else", but the bot must connect as "cjl_bot_user"'
    )
  })

  it('accepts a credential-free URL with MONGO_PASSWORD', () => {
    process.env.MONGO_PASSWORD = 'secret'
    expect(getConnectionConfig('mongodb://h1:1/cjl').options.auth).toEqual({ username: 'cjl_bot_user', password: 'secret' })
  })

  it('requires a password', () => {
    expect(() => getConnectionConfig('mongodb://h1:1/cjl')).toThrow('No password')
  })
})
