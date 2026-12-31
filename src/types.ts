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
  people: string[]; tags: string[]; rating: number | null; note: string; journal: string; cover_photo_id: string | null; goal_ids: string[]
}
export interface Photo extends Row { moment_id: string; sort_order: number; width: number; height: number; size: number; purged: boolean }
/** Image files on this device: photos added here, and copies of photos already looked at. */
export interface PhotoFile { id: string; uploaded: 0 | 1; full?: Blob; thumb?: Blob }
export interface Step { id: string; text: string; done: boolean }
export interface Goal extends Row {
  title: string; type: 'counted' | 'long' | 'one'; why: string; area: string
  start_date: string | null; target_date: string | null
  status: 'active' | 'done' | 'paused' | 'dropped'; drop_reason: string; done_on: string | null
  target_value: number | null; unit: string; count_what: 'times' | 'amount'; manual_count: number
  habit_ids: string[]; type_ids: string[]; tags: string[]
  steps: Step[]; next_step_id: string | null
}
export interface Measure extends Row { name: string; unit: string; sort_order: number; status: 'active' | 'archived' }
export interface MeasureLog extends Row { measure_id: string; date: string; value: number }
export interface Thought { id: string; date: string; text: string }
export interface Decision extends Row {
  title: string; notes: string; options: string[]; decide_by: string | null; thoughts: Thought[]
  status: 'open' | 'decided'; choice: string; reason: string; decided_on: string | null; look_back_on: string | null; outcome: string
}
