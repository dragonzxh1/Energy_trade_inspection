import { gasCases } from './energy-gas-cases.mjs'
import { readFile } from 'node:fs/promises'
import { validateCases } from './energy-sources.mjs'
import { shipCase } from './energy-ship-cases.mjs'

async function records(relative) {
  return JSON.parse(await readFile(new URL('../../data/'+relative,import.meta.url),'utf8'))
}

export async function readCorpus() {
  const editorial = await records('energy-cases.json')
  const ships = (await records('energy-evidence/ships.json')).map(shipCase)
  const gas = gasCases(await records('energy-evidence/gas.json'),await records('energy-evidence/amendments.json'))
  return validateCases([...editorial,...ships,...gas])
}
