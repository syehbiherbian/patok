export interface Token {
  field: number
  type: string
  value: string
  children: Token[]
}

/**
 * Membaca `data=!4m2!4m1!3e2` sebagai pohon. Tiap token berbentuk `!<field><tipe><nilai>`,
 * dan tipe `m` membuka grup berisi sejumlah token berikutnya, termasuk yang bersarang.
 */
export function parseDataParam(data: string): Token[] {
  const matches = [...data.matchAll(/!(\d+)([a-z])([^!]*)/g)]
  let next = 0

  function readUntil(end: number): Token[] {
    const siblings: Token[] = []
    while (next < end) {
      const [, field, type, value] = matches[next++]!
      const token: Token = { field: Number(field), type: type!, value: value!, children: [] }
      // Data yang terpotong bisa menyebut jumlah yang lebih besar dari sisa tokennya.
      if (type === 'm') token.children = readUntil(Math.min(next + Number(value), end))
      siblings.push(token)
    }
    return siblings
  }

  return readUntil(matches.length)
}

export function findToken(tokens: Token[] | undefined, field: number, type: string): Token | undefined {
  return tokens?.find(token => token.field === field && token.type === type)
}

export function findTokens(tokens: Token[] | undefined, field: number, type: string): Token[] {
  return tokens?.filter(token => token.field === field && token.type === type) ?? []
}
