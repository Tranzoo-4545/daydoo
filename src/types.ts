export interface Row { id: string; deleted: boolean; updated_at?: string; dirty: 0 | 1; rev: number }
export interface Habit extends Row {
  name: string; icon: string; color: string; sort_order: number
  kind: 'tick' | 'amount'; unit: string; usual_amount: number | null
  mode: 'target' | 'record'
  target_type: 'days' | 'amount'; target_value: number; target_period: 'week' | 'month'
  season: number[]; status: 'active' | 'paused' | 'archived'
}
export interface HabitLog extends Row { habit_id: string; date: string; amount: number | null; note: string }
export interface DayEntry extends Row { date: string; best: string; mood: number | null; vibes: string[]; journal: string }
export interface Setting extends Row { value: unknown }
export type Fields<T> = Omit<T, keyof Row>
export interface MomentType extends Row { name: string; icon: string; color: string; sort_order: number }
export interface Moment extends Row {
  title: string; date: string; end_date: string | null; type_id: string | null; place: string
  people: string[]; tags: string[]; rating: number | null; note: string; journal: string; cover_photo_id: string | null
}
export interface Photo extends Row { moment_id: string; sort_order: number; width: number; height: number; size: number; purged: boolean }
/** Image files on this device: photos added here, and copies of photos already looked at. */
export interface PhotoFile { id: string; uploaded: 0 | 1; full?: Blob; thumb?: Blob }
