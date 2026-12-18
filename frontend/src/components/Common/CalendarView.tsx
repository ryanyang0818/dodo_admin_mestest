import type { CalendarOptions } from "@fullcalendar/core"
import zhTw from "@fullcalendar/core/locales/zh-tw"
import dayGridPlugin from "@fullcalendar/daygrid"
import FullCalendar from "@fullcalendar/react"
import timeGridPlugin from "@fullcalendar/timegrid"

const plugins = [dayGridPlugin, timeGridPlugin]

export default function CalendarView(options: CalendarOptions) {
  return (
    <section
      aria-label="日曆"
      className="min-w-0 rounded-lg border bg-card p-3 text-sm text-card-foreground md:p-5 [--fc-border-color:var(--border)] [--fc-page-bg-color:var(--card)] [--fc-today-bg-color:var(--accent)] [&_.fc-toolbar]:flex-wrap [&_.fc-toolbar]:gap-2 [&_.fc-toolbar-title]:text-lg max-sm:[&_.fc-toolbar]:justify-center max-sm:[&_.fc-toolbar-title]:text-base"
    >
      <FullCalendar
        plugins={plugins}
        locale={zhTw}
        initialView="dayGridMonth"
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,timeGridDay",
        }}
        height={640}
        {...options}
      />
    </section>
  )
}
