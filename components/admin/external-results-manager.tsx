'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { AlertCircle, Download, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  createExternalResult,
  updateExternalResult,
  deleteExternalResult,
  previewRusaImport,
  importExternalResults,
} from '@/lib/actions/external-results'
import {
  EXTERNAL_EVENT_TYPES,
  EXTERNAL_EVENT_TYPE_LABELS,
  type ExternalEventType,
  type ExternalResultInput,
} from '@/lib/external-results/types'
import { RUSA_ORGANIZER } from '@/lib/external-results/rusa'

export interface AdminExternalResult {
  id: string
  rideDate: string
  organizer: string
  region: string | null
  eventName: string
  eventType: ExternalEventType
  distanceKm: number
  /** `H:MM`, or empty when the ride has no time. */
  finishTime: string
  homologationNumber: string | null
}

interface ExternalResultsManagerProps {
  riderId: string
  riderName: string
  results: AdminExternalResult[]
  /**
   * The rides could not be read. The card says so and offers no way to add or
   * import, because an admin who took the empty list for the truth would enter
   * rides that are already there.
   */
  loadFailed?: boolean
}

interface RideForm {
  rideDate: string
  organizer: string
  region: string
  eventName: string
  eventType: ExternalEventType
  distanceKm: string
  finishTime: string
  homologationNumber: string
}

const EMPTY_FORM: RideForm = {
  rideDate: '',
  organizer: '',
  region: '',
  eventName: '',
  eventType: 'brevet',
  distanceKm: '',
  finishTime: '',
  homologationNumber: '',
}

function toInput(form: RideForm): ExternalResultInput {
  return {
    rideDate: form.rideDate,
    organizer: form.organizer,
    region: form.region || null,
    eventName: form.eventName,
    eventType: form.eventType,
    distanceKm: /^\d+$/.test(form.distanceKm.trim()) ? parseInt(form.distanceKm, 10) : NaN,
    finishTime: form.finishTime || null,
    homologationNumber: form.homologationNumber || null,
  }
}

function TypeSelect({
  value,
  onChange,
  id,
  className,
}: {
  value: ExternalEventType
  onChange: (value: ExternalEventType) => void
  id?: string
  className?: string
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as ExternalEventType)}>
      <SelectTrigger id={id} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" sideOffset={4}>
        {EXTERNAL_EVENT_TYPES.map((type) => (
          <SelectItem key={type} value={type}>
            {EXTERNAL_EVENT_TYPE_LABELS[type]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** One row of the RUSA preview: the parsed ride, editable, with a tick box. */
interface ImportRow extends RideForm {
  key: string
  selected: boolean
  alreadyImported: boolean
  inClubResults: boolean
}

export function ExternalResultsManager({
  riderId,
  riderName,
  results,
  loadFailed = false,
}: ExternalResultsManagerProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  // Add / edit dialog. `editingId` is null while adding.
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<RideForm>(EMPTY_FORM)

  const [deleting, setDeleting] = useState<AdminExternalResult | null>(null)

  // RUSA import dialog.
  const [importOpen, setImportOpen] = useState(false)
  const [importUrl, setImportUrl] = useState('')
  const [importSource, setImportSource] = useState<string | null>(null)
  const [importMember, setImportMember] = useState<string | null>(null)
  const [importRows, setImportRows] = useState<ImportRow[]>([])

  const set = <K extends keyof RideForm>(key: K, value: RideForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }))

  const openAdd = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormOpen(true)
  }

  const openEdit = (result: AdminExternalResult) => {
    setEditingId(result.id)
    setForm({
      rideDate: result.rideDate,
      organizer: result.organizer,
      region: result.region ?? '',
      eventName: result.eventName,
      eventType: result.eventType,
      distanceKm: String(result.distanceKm),
      finishTime: result.finishTime,
      homologationNumber: result.homologationNumber ?? '',
    })
    setFormOpen(true)
  }

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const input = toInput(form)
      const res = editingId
        ? await updateExternalResult(editingId, input)
        : await createExternalResult(riderId, input)
      if (res.success) {
        toast.success(editingId ? 'Ride updated' : 'Ride added')
        setFormOpen(false)
        router.refresh()
      } else {
        toast.error(res.error || 'Failed to save the ride')
      }
    })
  }

  const handleDelete = () => {
    if (!deleting) return
    const target = deleting
    startTransition(async () => {
      const res = await deleteExternalResult(target.id)
      if (res.success) {
        toast.success('Ride deleted')
        setDeleting(null)
        router.refresh()
      } else {
        toast.error(res.error || 'Failed to delete the ride')
      }
    })
  }

  const openImport = () => {
    setImportUrl('')
    setImportSource(null)
    setImportMember(null)
    setImportRows([])
    setImportOpen(true)
  }

  const handlePreview = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await previewRusaImport(riderId, importUrl)
      if (!res.success || !res.data) {
        toast.error(res.error || 'Failed to read the RUSA page')
        return
      }
      setImportSource(res.data.sourceUrl)
      setImportMember(res.data.memberName)
      setImportRows(
        res.data.rides.map((ride, index) => ({
          key: `${index}-${ride.homologationNumber ?? ''}`,
          // Rides already on file start unticked so a re-import adds only what is new.
          // So does a ride the club already has a result for on that date
          // (RUSA lists Paris-Brest-Paris, for one): importing it counts it twice.
          selected: !ride.alreadyImported && !ride.inClubResults,
          alreadyImported: ride.alreadyImported,
          inClubResults: ride.inClubResults,
          rideDate: ride.date ?? '',
          organizer: RUSA_ORGANIZER,
          region: ride.region ?? '',
          eventName: ride.eventName,
          eventType: ride.eventType,
          distanceKm: ride.distanceKm === null ? '' : String(ride.distanceKm),
          finishTime: ride.finishTime ?? '',
          homologationNumber: ride.homologationNumber ?? '',
        }))
      )
    })
  }

  const setRow = (key: string, patch: Partial<ImportRow>) =>
    setImportRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))

  const selectedRows = importRows.filter((row) => row.selected)

  const handleImport = () => {
    if (!importSource) return
    const source = importSource
    startTransition(async () => {
      const res = await importExternalResults(riderId, source, selectedRows.map(toInput))
      if (res.success && res.data) {
        const { added, updated } = res.data
        toast.success(
          updated > 0
            ? `Added ${added}, updated ${updated}`
            : `Added ${added} ride${added === 1 ? '' : 's'}`
        )
        setImportOpen(false)
        router.refresh()
      } else {
        toast.error(res.error || 'Import failed')
      }
    })
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Rides with other clubs</CardTitle>
          <CardDescription>
            Shown on the rider&apos;s profile and year in review, and counted in their personal
            totals there. Never counted toward awards, records or club totals.
          </CardDescription>
        </div>
        {!loadFailed && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={openImport}>
              <Download className="h-4 w-4 mr-2" />
              Import from RUSA
            </Button>
            <Button size="sm" onClick={openAdd}>
              <Plus className="h-4 w-4 mr-2" />
              Add ride
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {loadFailed ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Could not load this rider&apos;s rides with other clubs. Reload the page before adding
              or importing any, so rides already on file are not entered twice.
            </AlertDescription>
          </Alert>
        ) : results.length === 0 ? (
          <p className="text-muted-foreground text-sm">No rides with other clubs recorded.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="hidden sm:table-cell">Distance</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead className="hidden md:table-cell">Cert No.</TableHead>
                  <TableHead className="w-[90px]">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((result) => (
                  <TableRow key={result.id}>
                    <TableCell>
                      <span className="font-medium">{result.eventName}</span>
                      <p className="text-sm text-muted-foreground">
                        {[
                          result.organizer,
                          result.region,
                          EXTERNAL_EVENT_TYPE_LABELS[result.eventType],
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{result.rideDate}</TableCell>
                    <TableCell className="hidden sm:table-cell">{result.distanceKm} km</TableCell>
                    <TableCell className="font-mono">{result.finishTime || '—'}</TableCell>
                    <TableCell className="hidden md:table-cell text-muted-foreground">
                      {result.homologationNumber ?? '—'}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => openEdit(result)}
                          aria-label={`Edit ${result.eventName}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => setDeleting(result)}
                          aria-label={`Delete ${result.eventName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {/* Add / edit */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleSave} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{editingId ? 'Edit ride' : 'Add a ride with another club'}</DialogTitle>
              <DialogDescription>
                Finished rides only. {riderName}&apos;s profile will show the club and region beside
                the ride.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor="ext-event-name">Event name</Label>
              <Input
                id="ext-event-name"
                value={form.eventName}
                onChange={(e) => set('eventName', e.target.value)}
                maxLength={160}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ext-organizer">Organizing club</Label>
                <Input
                  id="ext-organizer"
                  value={form.organizer}
                  onChange={(e) => set('organizer', e.target.value)}
                  placeholder="Randonneurs USA"
                  maxLength={120}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ext-region">Region (optional)</Label>
                <Input
                  id="ext-region"
                  value={form.region}
                  onChange={(e) => set('region', e.target.value)}
                  placeholder="FL: Southern"
                  maxLength={120}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ext-date">Date</Label>
                <Input
                  id="ext-date"
                  type="date"
                  value={form.rideDate}
                  onChange={(e) => set('rideDate', e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ext-type">Type</Label>
                <TypeSelect
                  id="ext-type"
                  className="w-full"
                  value={form.eventType}
                  onChange={(v) => set('eventType', v)}
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ext-distance">Distance (km)</Label>
                <Input
                  id="ext-distance"
                  inputMode="numeric"
                  value={form.distanceKm}
                  onChange={(e) => set('distanceKm', e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ext-time">Time (H:MM)</Label>
                <Input
                  id="ext-time"
                  value={form.finishTime}
                  onChange={(e) => set('finishTime', e.target.value)}
                  placeholder="13:20"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ext-cert">Cert No.</Label>
                <Input
                  id="ext-cert"
                  value={form.homologationNumber}
                  onChange={(e) => set('homologationNumber', e.target.value)}
                  maxLength={40}
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingId ? 'Save' : 'Add ride'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this ride?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `${deleting.eventName} (${deleting.organizer}, ${deleting.rideDate}) will be removed from ${riderName}'s profile.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleDelete()
              }}
              disabled={isPending}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* RUSA import */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import from Randonneurs USA</DialogTitle>
            <DialogDescription>
              Paste the link to the member&apos;s RUSA results page. Nothing is saved until you
              review the rides and choose Import.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePreview} className="flex gap-2">
            <Input
              aria-label="RUSA results link"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              placeholder="https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=…"
              required
            />
            <Button type="submit" variant="outline" disabled={isPending}>
              {isPending && importRows.length === 0 ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                'Read page'
              )}
            </Button>
          </form>

          {importRows.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm">
                RUSA lists these rides for{' '}
                <span className="font-medium">{importMember ?? 'an unnamed member'}</span>. You are
                adding them to <span className="font-medium">{riderName}</span>.
              </p>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8">
                        <span className="sr-only">Import</span>
                      </TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Event name</TableHead>
                      <TableHead>Region</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Km</TableHead>
                      <TableHead>Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {importRows.map((row) => (
                      <TableRow key={row.key}>
                        <TableCell>
                          <Checkbox
                            checked={row.selected}
                            onCheckedChange={(checked) =>
                              setRow(row.key, { selected: checked === true })
                            }
                            aria-label={`Import ${row.eventName || row.rideDate}`}
                          />
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {row.rideDate || '—'}
                          {row.alreadyImported && (
                            <p className="text-xs text-muted-foreground">Already imported</p>
                          )}
                          {row.inClubResults && !row.alreadyImported && (
                            <p className="text-xs text-muted-foreground">
                              Club result on this date
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Input
                            className="h-8 min-w-[14rem]"
                            aria-label="Event name"
                            aria-invalid={row.selected && !row.eventName.trim()}
                            value={row.eventName}
                            onChange={(e) => setRow(row.key, { eventName: e.target.value })}
                            placeholder="RUSA has no name for this ride"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            className="h-8 w-32"
                            aria-label="Region"
                            value={row.region}
                            onChange={(e) => setRow(row.key, { region: e.target.value })}
                          />
                        </TableCell>
                        <TableCell>
                          <TypeSelect
                            className="h-8 w-[120px]"
                            value={row.eventType}
                            onChange={(v) => setRow(row.key, { eventType: v })}
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            className="h-8 w-20"
                            aria-label="Distance in km"
                            inputMode="numeric"
                            value={row.distanceKm}
                            onChange={(e) => setRow(row.key, { distanceKm: e.target.value })}
                          />
                        </TableCell>
                        <TableCell className="font-mono">{row.finishTime || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleImport} disabled={isPending || selectedRows.length === 0}>
              {isPending && importRows.length > 0 && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Import {selectedRows.length || ''} ride{selectedRows.length === 1 ? '' : 's'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
