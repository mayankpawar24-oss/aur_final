import { useMemo } from "react";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  Line,
  ComposedChart,
} from "recharts";
import { TrendingUp, TrendingDown } from "lucide-react";

interface AnalyticsChartProps {
  selectedMine?: string;
  dateRange?: number[];
  startDate?: Date;
  endDate?: Date;
  analysisData?: any;
}

const AnalyticsChart = ({ selectedMine = "m1", dateRange = [25, 85], startDate, endDate, analysisData }: AnalyticsChartProps) => {
  const data = useMemo(() => {
    if (analysisData?.time_series) {
      try {
        const { dates, legal_excavated_area, no_go_excavated_area } = analysisData.time_series;
        if (!Array.isArray(dates) || !Array.isArray(legal_excavated_area) || !Array.isArray(no_go_excavated_area)) {
          throw new Error('Invalid time series data structure');
        }
        return dates.map((date: string, i: number) => ({
          monthKey: date,
          monthLabel: new Date(`${date}-01`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
          date: new Date(`${date}-01`),
          excavated: Number(legal_excavated_area[i]) || 0,
          noGoZone: Number(no_go_excavated_area[i]) || 0,
        }));
      } catch (error) {
        console.warn('Error processing time series data:', error);
        return [];
      }
    }
    
    return [];
  }, [analysisData]);

  const filteredData = useMemo(() => {
    if (!startDate || !endDate) return data;
    return data.filter((point) => point.date >= startDate && point.date <= endDate);
  }, [data, startDate, endDate]);
  
  const miningIntensityIndex = analysisData?.enhanced_metrics?.mining_intensity_index || 0;
  const series = filteredData.length ? filteredData : data;
  const latestExcavated = series.length > 0 ? series[series.length - 1]?.excavated || 0 : 0;
  const firstExcavated = series.length > 0 ? series[0]?.excavated || 0 : 0;
  const trend = series.length > 1 && latestExcavated > firstExcavated ? "up" : series.length > 1 ? "down" : "neutral";
  const change = series.length > 1 && firstExcavated !== 0 ? Math.abs(((latestExcavated - firstExcavated) / firstExcavated) * 100).toFixed(1) : "0.0";

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-popover/95 backdrop-blur-sm border border-border rounded-lg p-3 shadow-xl">
          <p className="text-sm font-semibold text-foreground mb-2">{label}</p>
          {payload.map((entry: any, index: number) => (
            <div key={index} className="flex items-center gap-2 text-sm">
              <div 
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span className="text-muted-foreground">{entry.name}:</span>
              <span className="font-mono font-medium text-foreground">{entry.value} ha</span>
            </div>
          ))}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="h-full flex flex-col p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-4">
          <h3 className="text-sm font-semibold text-foreground">Excavation Activity Timeline</h3>
          <div className={`flex items-center gap-1 px-2 py-1 rounded-md ${
            trend === "up" ? "bg-status-warning/10 text-status-warning" : trend === "down" ? "bg-primary/10 text-primary" : "bg-muted/10 text-muted-foreground"
          }`}>
            {trend === "up" ? <TrendingUp className="w-3 h-3" /> : trend === "down" ? <TrendingDown className="w-3 h-3" /> : <span className="w-3 h-3 flex items-center justify-center text-xs">-</span>}
            <span className="text-xs font-medium">{change}%</span>
          </div>
          {miningIntensityIndex > 0 && (
            <div className="flex items-center gap-1 px-2 py-1 rounded-md bg-muted/30 border border-border" title="Mining intensity relative to legal area">
              <span className="text-xs text-muted-foreground">Intensity:</span>
              <span className="text-xs font-semibold text-foreground">{(miningIntensityIndex * 100).toFixed(0)}%</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <div className="w-8 h-1 bg-gradient-to-r from-excavation/50 to-excavation rounded-full" />
            <span className="text-xs text-muted-foreground">Legal Zone</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-0.5 bg-nogozone rounded-full" />
            <span className="text-xs text-muted-foreground">No-Go Zone</span>
          </div>
        </div>
      </div>
      
      <div className="flex-1 min-h-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={series} margin={{ top: 5, right: 15, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="excavatedGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(40 18% 58%)" stopOpacity={0.4} />
                <stop offset="100%" stopColor="hsl(40 18% 58%)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid 
              strokeDasharray="3 3" 
              stroke="hsl(220 10% 18%)" 
              vertical={false}
            />
            <XAxis 
              dataKey="monthLabel" 
              tick={{ fontSize: 11, fill: 'hsl(40 8% 50%)' }}
              axisLine={{ stroke: 'hsl(220 10% 18%)' }}
              tickLine={false}
            />
            <YAxis 
              tick={{ fontSize: 11, fill: 'hsl(40 8% 50%)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(value) => `${value}`}
              width={35}
            />
            <Tooltip content={<CustomTooltip />} />
            <Area
              type="monotone"
              dataKey="excavated"
              stroke="hsl(40 18% 58%)"
              strokeWidth={2}
              fill="url(#excavatedGradient)"
              name="Legal Zone"
            />
            <Line
              type="monotone"
              dataKey="noGoZone"
              stroke="hsl(10 45% 40%)"
              strokeWidth={2}
              dot={false}
              name="No-Go Zone"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default AnalyticsChart;
