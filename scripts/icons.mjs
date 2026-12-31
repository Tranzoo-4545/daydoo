// Regenerates the PNG icons from public/icon.svg: node scripts/icons.mjs
import sharp from 'sharp'
import { readFileSync } from 'node:fs'
const svg = readFileSync('public/icon.svg', 'utf8')
const square = Buffer.from(svg.replace('rx="116"', ''))
await sharp(Buffer.from(svg)).resize(192).png().toFile('public/icon-192.png')
await sharp(Buffer.from(svg)).resize(512).png().toFile('public/icon-512.png')
await sharp(square).resize(512).png().toFile('public/icon-maskable.png')
await sharp(square).resize(180).png().toFile('public/apple-touch-icon.png')
