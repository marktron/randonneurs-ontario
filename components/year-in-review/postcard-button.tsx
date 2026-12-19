'use client'

import { ImageDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface PostcardButtonProps {
  /** The postcard route with the page's key, e.g. `/year-in-review/2026/fred-chagnon/postcard?k=...`. */
  href: string
  /** Name the PNG saves as. */
  fileName: string
}

/** What the tooltip says the image is for. */
export const SHARE_IMAGE_HINT = 'An overview of your season, sized for social media.'

/**
 * Downloads the rider's share image (a 1080 x 1350 PNG; "postcard" in the
 * code and the URL). Styled like the Print button, with a tooltip on hover
 * and keyboard focus saying what it is for.
 */
export function PostcardButton({ href, fileName }: PostcardButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          asChild
          variant="outline"
          size="lg"
          className="h-11 bg-white hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground focus-visible:outline-solid"
        >
          <a href={href} download={fileName} referrerPolicy="no-referrer">
            <ImageDown aria-hidden="true" data-icon="inline-start" />
            Download shareable image
          </a>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {SHARE_IMAGE_HINT}
      </TooltipContent>
    </Tooltip>
  )
}
