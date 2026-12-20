import type { Element, ElementContent, Root, RootContent } from 'hast'

type Node = Root | RootContent | ElementContent

function textOf(node: Node): string {
  if (node.type === 'text') return node.value
  if ('children' in node) return node.children.map(textOf).join('')
  return ''
}

function elements(node: Element, tagName: string): Element[] {
  return node.children.filter((c): c is Element => c.type === 'element' && c.tagName === tagName)
}

function labelTable(table: Element) {
  const headRow = elements(table, 'thead').flatMap((thead) => elements(thead, 'tr'))[0]
  if (!headRow) return
  const labels = elements(headRow, 'th').map((th) => textOf(th).trim())

  for (const tbody of elements(table, 'tbody')) {
    for (const row of elements(tbody, 'tr')) {
      elements(row, 'td').forEach((cell, i) => {
        if (labels[i]) cell.properties = { ...cell.properties, dataLabel: labels[i] }
      })
    }
  }
}

function walk(node: Node) {
  if (node.type === 'element' && node.tagName === 'table') {
    labelTable(node)
    return
  }
  if ('children' in node) node.children.forEach(walk)
}

/**
 * Rehype plugin: copies each column's header text onto its body cells as
 * `data-label`, so CSS can show "label: value" pairs when a table's rows are
 * stacked as cards on small screens (see `.table-cards` in globals.css).
 */
export function rehypeTableLabels() {
  return (tree: Root) => walk(tree)
}
