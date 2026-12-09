import { ImageDown } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface PostcardButtonProps {
  /** The postcard route with the page's key, e.g. `/year-in-review/2026/fred-chagnon/postcard?k=...`. */
  href: string
  /** Name the PNG saves as. */
  fileName: string
}

/** Downloads the rider's season postcard (a 1080 x 1350 PNG). Styled like the Print button. */
export function PostcardButton({ href, fileName }: PostcardButtonProps) {
  return (
    <Button
      asChild
      variant="outline"
      size="lg"
      className="h-11 bg-white hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
    >
      <a href={href} download={fileName} referrerPolicy="no-referrer">
        <ImageDown aria-hidden="true" data-icon="inline-start" />
        Download postcard
      </a>
    </Button>
  )
}
