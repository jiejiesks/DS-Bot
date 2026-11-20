import assert from 'node:assert/strict'
import { test } from 'node:test'
import { voiceProvider } from '../src/host/voice-skills.js'

test('the voice-message skill is offered and tells a Bot to use send_file with a secret key', async () => {
  const provider = voiceProvider()
  const [item] = await provider.list()
  assert.equal(item.name, 'voice-message')
  assert.equal(item.invocation.modelInvocable, true)
  const skill = await provider.get(item)
  assert.match(skill.description, /Fish Audio/)
  assert.match(skill.content, /request_secret/)
  assert.match(skill.content, /DSH_SECRET_FISH_AUDIO_API_KEY/)
  assert.match(skill.content, /send_file/)
  assert.match(skill.content, /--connect-to api\.fish\.audio/)
  assert.doesNotMatch(skill.content, /sk-fish/)
})
