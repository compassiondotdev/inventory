export const dt = (v?: string) => (v || '').slice(0, 16).replace('T', ' ')

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "4 Dec 2026" (dates are stored as YYYY-MM-DD)
export function day(v?: string) {
  if (!v) return ''
  const [y, m, d] = v.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return v
  return `${d} ${months[m - 1]} ${y}`
}

// "Today 09:46", "Yesterday 18:02", "3 Dec 14:10", "3 Dec 2025"
export function when(ts?: string, today?: string) {
  if (!ts) return ''
  const date = ts.slice(0, 10)
  const time = ts.slice(11, 16)
  if (today) {
    if (date === today) return time ? `Today ${time}` : 'Today'
    const y = new Date(today)
    y.setDate(y.getDate() - 1)
    if (date === y.toISOString().slice(0, 10)) return time ? `Yesterday ${time}` : 'Yesterday'
    if (date.slice(0, 4) === today.slice(0, 4)) {
      const [, m, d] = date.split('-').map(Number)
      return `${d} ${months[m - 1]}${time ? ' ' + time : ''}`
    }
  }
  return day(date)
}

export const euro = (n?: number | null) =>
  n == null ? '' : '€ ' + n.toLocaleString(undefined, { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })

export const size = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' kB')

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export function greeting(name: string) {
  const h = new Date().getHours()
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  return name ? `${part}, ${name.split(' ')[0]}` : part
}
