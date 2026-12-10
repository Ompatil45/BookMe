import { Bar, BarChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function OpenTimesChart({ days }: { days: { label: string; times: number }[] }) {
  return (
    <div className="chart-area" aria-label="Bar chart of open times by day" role="img">
      <ResponsiveContainer width="100%" height={210} minWidth={0}>
        <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={16} />
          <YAxis allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: "var(--wash)" }} />
          <Bar dataKey="times" name="Open times" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function WeekChart({ openDays }: { openDays: number }) {
  const distribution = [
    { name: "Open", value: openDays, fill: "var(--accent)" },
    { name: "Closed", value: 7 - openDays, fill: "#b7ccbd" },
  ].filter(({ value }) => value > 0);
  return (
    <div className="donut-area" aria-hidden="true">
      <ResponsiveContainer width="100%" height={145} minWidth={0}>
        <PieChart accessibilityLayer={false}><Pie data={distribution} dataKey="value" innerRadius={46} outerRadius={62} stroke="none" isAnimationActive={false} /></PieChart>
      </ResponsiveContainer>
      <strong>{openDays}/7</strong>
    </div>
  );
}
