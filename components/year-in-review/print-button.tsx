'use client'

import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Opens the browser's print dialog for the year in review sheet. */
export function PrintButton() {
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className="h-11 bg-white hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:outline-solid"
      onClick={() => window.print()}
    >
      <Printer aria-hidden="true" data-icon="inline-start" />
      Print
    </Button>
  )
}
