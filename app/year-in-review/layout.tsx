// Static print stylesheet for the year in review sheet, imported here so it
// only loads on this route and is in <head> before the page prints.
import './year-in-review-print.css'

export default function YearInReviewLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
