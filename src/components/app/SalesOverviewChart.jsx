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

export default function SalesOverviewChart({ data, label, currency }) {
  return (
    <div className="mt-4 h-48 sm:h-60" aria-label={`${label} chart`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 8, right: 8, left: -4, bottom: 0 }}
        >
          <defs>
            <linearGradient id="salesArea" x1="0" x2="0" y1="0" y2="1">
              <stop
                offset="5%"
                stopColor="var(--action-blue)"
                stopOpacity={0.35}
              />
              <stop
                offset="95%"
                stopColor="var(--action-blue)"
                stopOpacity={0.02}
              />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#dce5f2" />
          <XAxis
            dataKey="day"
            axisLine={false}
            tickLine={false}
            tickFormatter={(day) => day.slice(5)}
            tick={{ fill: "#506381", fontSize: 12 }}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#506381", fontSize: 12 }}
            tickFormatter={(value) =>
              `${currency ? "₹" : ""}${value >= 1000 ? `${Math.round(value / 100) / 10}k` : value}`
            }
            allowDecimals={currency}
            width={53}
          />
          <Tooltip
            formatter={(value) => [
              currency ? money(value) : value.toLocaleString("en-IN"),
              label,
            ]}
            contentStyle={{
              borderRadius: "12px",
              borderColor: "#dce5f2",
              fontSize: "12px",
            }}
          />
          <Area
            type="monotone"
            isAnimationActive={false}
            dataKey="amount"
            stroke="var(--action-blue)"
            strokeWidth={3}
            dot={data.length <= 7}
            fill="url(#salesArea)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
