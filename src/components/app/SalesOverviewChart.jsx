import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money } from "./PageLayout";

export default function SalesOverviewChart({ data }) {
  return (
    <div className="mt-5 h-56" aria-label="Weekly sales overview chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
        >
          <defs>
            <linearGradient id="salesArea" x1="0" x2="0" y1="0" y2="1">
              <stop offset="5%" stopColor="#095ccd" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#095ccd" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="#e2e8f0"
            strokeDasharray="3 3"
          />
          <XAxis
            dataKey="day"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#94a3b8", fontSize: 12 }}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#94a3b8", fontSize: 12 }}
            tickFormatter={(value) => `₹${Math.round(value / 1000)}k`}
            width={42}
          />
          <Tooltip
            formatter={(value) => [money(value), "Sales"]}
            contentStyle={{
              borderRadius: "12px",
              borderColor: "#e2e8f0",
              fontSize: "12px",
            }}
          />
          <Area
            type="monotone"
            dataKey="amount"
            stroke="#095ccd"
            strokeWidth={3}
            fill="url(#salesArea)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
