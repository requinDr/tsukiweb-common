import fs from 'fs/promises'
import path from 'path'

export async function decodeNscript(inputFile: string): Promise<string> {
  const inputBuffer = await fs.readFile(inputFile)

  const outputBuffer = Buffer.from(inputBuffer.map(byte => byte ^ 0x84))

  const decoder = new TextDecoder('shift_jis')
  return decoder.decode(outputBuffer)
}

export async function extractNscript(inputFile: string, outputFile: string) {
  const decodedText = await decodeNscript(inputFile)

  await fs.mkdir(path.dirname(outputFile), { recursive: true })
  await fs.writeFile(outputFile, decodedText, 'utf-8')
}