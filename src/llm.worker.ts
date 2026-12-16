import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm'
import { gateNetwork } from './worker-network'

const allow = gateNetwork()
const handler = new WebWorkerMLCEngineHandler()
self.onmessage = event => {
  if (event.data?.kind === 'network-permission') allow(event.data.allowed === true)
  else handler.onmessage(event)
}
