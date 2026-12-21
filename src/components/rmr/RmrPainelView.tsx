import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LayoutDashboard,
  Calendar,
  FilterX,
  Wrench,
  Package,
  DollarSign,
  CalendarDays,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import type { RmrLancamento, RmrStoreData } from '../../types/rmr';
import { getSupabaseClient } from '../../lib/supabase';
import { EMPTY_RMR_DATA, fetchLatestRmrData } from '../../utils/rmrStorage';

const formatCurrencyBR = (value: number): string => {
  const num = Number.isFinite(value) ? value : 0;
  return num.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
};

const formatPercentBR = (value: number): string => {
  const num = Number.isFinite(value) ? value : 0;
  return `${num.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
};

const normalizeText = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const classifyTipoServico = (nome: string): 'peca' | 'servico' => {
  const norm = normalizeText(nome);
  if (norm.includes('peca')) return 'peca';
  return 'servico';
};

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const formatMonthLabelBR = (monthKey: string): string => {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const monthName = MONTH_NAMES_PT[monthIdx];
  return monthName ? `${monthName}/${year}` : monthKey;
};

const formatMonthShortBR = (monthKey: string): string => {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const monthName = MONTH_SHORT_PT[monthIdx];
  return monthName ? `${monthName}/${year}` : monthKey;
};

const formatCurrencyAxisLabel = (value: number, useThousands: boolean): string => {
  if (value === 0) return 'R$ 0';
  if (useThousands && value >= 1000 && value % 1000 === 0) {
    return `R$ ${Math.round(value / 1000).toLocaleString('pt-BR')} mil`;
  }
  return `R$ ${Math.round(value).toLocaleString('pt-BR')}`;
};

const formatCurrencyBarLabel = (value: number): string => {
  const num = Number.isFinite(value) ? value : 0;
  const isWhole = Math.abs(num - Math.round(num)) < 0.005;
  return `R$ ${num.toLocaleString('pt-BR', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  })}`;
};

const formatWholePercentBR = (value: number): string => {
  if (value > 0 && value < 0.5) return '<1%';
  return `${Math.round(value)}%`;
};

const computeNiceScale = (maxValue: number) => {
  if (maxValue <= 0) {
    return {
      maxTick: 1000,
      ticks: [0, 250, 500, 750, 1000],
      useThousands: false,
    };
  }

  // Espaço extra no topo para acomodar os badges "Total:" sem cortar
  const targetMax = maxValue * 1.28;
  const targetIntervals = 5;
  const roughStep = targetMax / targetIntervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;

  let niceFactor = 1;
  if (normalized <= 1) niceFactor = 1;
  else if (normalized <= 2) niceFactor = 2;
  else if (normalized <= 2.5) niceFactor = 2.5;
  else if (normalized <= 5) niceFactor = 5;
  else niceFactor = 10;

  const step = niceFactor * magnitude;
  const maxTick = Math.ceil(targetMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= maxTick + step * 0.001; v += step) {
    ticks.push(Math.round(v * 100) / 100);
  }

  return {
    maxTick,
    ticks,
    useThousands: maxTick >= 10000,
  };
};

export const RmrPainelView: React.FC = () => {
  const [rmrData, setRmrData] = useState<RmrStoreData>(EMPTY_RMR_DATA);
  const [isLoading, setIsLoading] = useState(true);
  const [filterDataInicio, setFilterDataInicio] = useState('');
  const [filterDataFim, setFilterDataFim] = useState('');
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);

  const loadRmrData = useCallback(async () => {
    try {
      const latest = await fetchLatestRmrData();
      setRmrData((prev) =>
        JSON.stringify(prev) !== JSON.stringify(latest) ? latest : prev
      );
    } catch (err) {
      console.error('Erro ao carregar dados do painel RMR:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    let channel: any = null;
    let activeClient: any = null;

    loadRmrData();

    const setupRealtime = async () => {
      const client = await getSupabaseClient();
      if (!client || !isMounted) return;
      activeClient = client;

      channel = client
        .channel('rmr-painel-realtime-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
          loadRmrData();
        })
        .subscribe();
    };

    setupRealtime();

    const intervalId = setInterval(() => {
      loadRmrData();
    }, 5000);

    const onFocus = () => {
      loadRmrData();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      if (activeClient && channel) {
        activeClient.removeChannel(channel);
      }
    };
  }, [loadRmrData]);

  const servicosMap = useMemo(
    () => new Map(rmrData.tiposServicos.map((s) => [s.id, s.nome])),
    [rmrData.tiposServicos]
  );

  const hasActiveFilters = Boolean(filterDataInicio || filterDataFim);

  const clearFilters = () => {
    setFilterDataInicio('');
    setFilterDataFim('');
  };

  const filteredLancamentos = useMemo(() => {
    return rmrData.lancamentos.filter((lanc: RmrLancamento) => {
      if (filterDataInicio && lanc.data < filterDataInicio) return false;
      if (filterDataFim && lanc.data > filterDataFim) return false;
      return true;
    });
  }, [rmrData.lancamentos, filterDataInicio, filterDataFim]);

  const summary = useMemo(() => {
    let total = 0;
    let servicoValor = 0;
    let servicoQtd = 0;
    let pecaValor = 0;
    let pecaQtd = 0;

    const byMonth = new Map<
      string,
      {
        monthKey: string;
        total: number;
        servicoValor: number;
        pecaValor: number;
        qtd: number;
      }
    >();

    for (const lanc of filteredLancamentos) {
      const valor = Number.isFinite(lanc.valorFaturamento) ? lanc.valorFaturamento : 0;
      const tipoNome = servicosMap.get(lanc.tipoServicoId) || lanc.tipoServicoNome || 'Não informado';
      const categoria = classifyTipoServico(tipoNome);

      total += valor;
      if (categoria === 'peca') {
        pecaValor += valor;
        pecaQtd += 1;
      } else {
        servicoValor += valor;
        servicoQtd += 1;
      }

      const monthKey = lanc.data && lanc.data.length >= 7 ? lanc.data.slice(0, 7) : 'sem-data';
      const existingMonth = byMonth.get(monthKey);
      if (existingMonth) {
        existingMonth.total += valor;
        existingMonth.qtd += 1;
        if (categoria === 'peca') {
          existingMonth.pecaValor += valor;
        } else {
          existingMonth.servicoValor += valor;
        }
      } else {
        byMonth.set(monthKey, {
          monthKey,
          total: valor,
          servicoValor: categoria === 'servico' ? valor : 0,
          pecaValor: categoria === 'peca' ? valor : 0,
          qtd: 1,
        });
      }
    }

    const servicoPct = total > 0 ? (servicoValor / total) * 100 : 0;
    const pecaPct = total > 0 ? (pecaValor / total) * 100 : 0;

    const monthly = Array.from(byMonth.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((m) => ({
        ...m,
        label: m.monthKey === 'sem-data' ? 'Sem data' : formatMonthLabelBR(m.monthKey),
        shortLabel: m.monthKey === 'sem-data' ? 'S/ data' : formatMonthShortBR(m.monthKey),
        servicoPct: m.total > 0 ? (m.servicoValor / m.total) * 100 : 0,
        pecaPct: m.total > 0 ? (m.pecaValor / m.total) * 100 : 0,
      }));

    const maxMonthTotal = monthly.reduce((max, m) => Math.max(max, m.total), 0);

    return {
      total,
      qtdTotal: filteredLancamentos.length,
      servicoValor,
      servicoPct,
      servicoQtd,
      pecaValor,
      pecaPct,
      pecaQtd,
      monthly,
      maxMonthTotal,
    };
  }, [filteredLancamentos, servicosMap]);

  const monthScale = useMemo(
    () => computeNiceScale(summary.maxMonthTotal),
    [summary.maxMonthTotal]
  );

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <LayoutDashboard className="w-5 h-5" />
            </div>
            <span>Painel</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            RMR · Resumo do faturamento total separado entre serviço e peça.
          </p>
        </div>
      </div>

      {/* Filtro de Data Inicial e Final */}
      <Card variant="glass">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Data Inicial
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={filterDataInicio}
                  onChange={(e) => setFilterDataInicio(e.target.value)}
                  className="w-full h-9 pl-8 pr-2 bg-slate-50 border border-slate-300 rounded-lg text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Data Final
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={filterDataFim}
                  onChange={(e) => setFilterDataFim(e.target.value)}
                  className="w-full h-9 pl-8 pr-2 bg-slate-50 border border-slate-300 rounded-lg text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="sm:col-span-2 flex items-center">
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  leftIcon={<FilterX className="w-3.5 h-3.5" />}
                  className="w-full h-9 text-xs text-slate-600 hover:text-slate-900 border border-slate-200"
                >
                  Limpar
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Card Principal: Faturamento Total + Serviço e Peça (Valor e Porcentagem) */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-4 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-base sm:text-lg text-slate-900 flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-amber-600" />
              <span>Faturamento Total</span>
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {summary.qtdTotal} lançamento(s)
              {hasActiveFilters ? ' no período filtrado' : ' no total'}
            </span>
          </div>
        </CardHeader>

        <CardContent className="pt-6 space-y-6">
          {isLoading && rmrData.lancamentos.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Carregando dados do painel...
            </div>
          ) : (
            <>
              {/* Valor Total em destaque */}
              <div className="p-5 sm:p-6 rounded-2xl bg-[#091120] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Faturamento Total
                  </p>
                  <p className="text-3xl sm:text-4xl font-bold font-mono tracking-tight text-amber-400 mt-1">
                    {formatCurrencyBR(summary.total)}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs text-slate-400">Distribuição do período</p>
                  <p className="text-sm font-semibold text-white mt-1">
                    {formatPercentBR(summary.servicoPct)} Serviço ·{' '}
                    {formatPercentBR(summary.pecaPct)} Peça
                  </p>
                </div>
              </div>

              {/* Barra de proporção Serviço x Peça */}
              <div className="space-y-2">
                <div className="w-full h-3.5 rounded-full bg-slate-100 overflow-hidden flex border border-slate-200">
                  {summary.total > 0 ? (
                    <>
                      <div
                        className="h-full bg-amber-500 transition-all duration-300"
                        style={{ width: `${summary.servicoPct}%` }}
                        title={`Serviço: ${formatPercentBR(summary.servicoPct)}`}
                      />
                      <div
                        className="h-full bg-slate-800 transition-all duration-300"
                        style={{ width: `${summary.pecaPct}%` }}
                        title={`Peça: ${formatPercentBR(summary.pecaPct)}`}
                      />
                    </>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <div className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                    <span className="font-medium">Serviço ({formatPercentBR(summary.servicoPct)})</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-800 inline-block" />
                    <span className="font-medium">Peça ({formatPercentBR(summary.pecaPct)})</span>
                  </div>
                </div>
              </div>

              {/* Detalhamento Serviço e Peça */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Serviço */}
                <div className="p-5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-9 h-9 rounded-xl bg-white border border-amber-200 flex items-center justify-center text-amber-600">
                        <Wrench className="w-4 h-4" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                          Serviço
                        </p>
                        <p className="text-[11px] text-amber-700/80">
                          {summary.servicoQtd} lançamento(s)
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-200/70 text-amber-950 font-mono text-sm font-bold">
                      {formatPercentBR(summary.servicoPct)}
                    </span>
                  </div>
                  <p className="text-2xl font-bold font-mono text-slate-900">
                    {formatCurrencyBR(summary.servicoValor)}
                  </p>
                </div>

                {/* Peça */}
                <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700">
                        <Package className="w-4 h-4" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                          Peça
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {summary.pecaQtd} lançamento(s)
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-900 font-mono text-sm font-bold">
                      {formatPercentBR(summary.pecaPct)}
                    </span>
                  </div>
                  <p className="text-2xl font-bold font-mono text-slate-900">
                    {formatCurrencyBR(summary.pecaValor)}
                  </p>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Faturamento Mês a Mês — Colunas Empilhadas com Linha de Total */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-amber-600" />
              <span>Faturamento Mês a Mês</span>
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {summary.monthly.length} mês(es)
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          {summary.monthly.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {hasActiveFilters
                ? 'Nenhum faturamento encontrado no período selecionado.'
                : 'Nenhum lançamento registrado ainda.'}
            </div>
          ) : (
            (() => {
              const count = summary.monthly.length;
              const padLeft = monthScale.useThousands ? 92 : 84;
              const padRight = 28;
              const padTop = 58;
              const padBottom = 38;
              const plotHeight = 310;
              const slotWidth = count <= 6 ? 132 : count <= 9 ? 110 : 96;
              const plotWidth = Math.max(count * slotWidth, 620);
              const stepWidth = plotWidth / count;
              const barWidth = Math.min(Math.max(stepWidth * 0.66, 56), 88);
              const svgWidth = padLeft + plotWidth + padRight;
              const svgHeight = padTop + plotHeight + padBottom;
              const baselineY = padTop + plotHeight;

              const valueToY = (val: number) =>
                baselineY - (monthScale.maxTick > 0 ? (val / monthScale.maxTick) * plotHeight : 0);

              const points = summary.monthly.map((m, idx) => {
                const cx = padLeft + idx * stepWidth + stepWidth / 2;
                const x = cx - barWidth / 2;
                const servicoH =
                  monthScale.maxTick > 0 ? (m.servicoValor / monthScale.maxTick) * plotHeight : 0;
                const pecaH =
                  monthScale.maxTick > 0 ? (m.pecaValor / monthScale.maxTick) * plotHeight : 0;
                const servicoY = baselineY - servicoH;
                const pecaY = servicoY - pecaH;
                const topY = Math.min(servicoY, pecaY);
                const xLabel = m.shortLabel;

                return {
                  ...m,
                  cx,
                  x,
                  servicoH,
                  servicoY,
                  pecaH,
                  pecaY,
                  topY,
                  xLabel,
                };
              });

              const polylinePoints = points.map((p) => `${p.cx},${p.topY}`).join(' ');
              const hoveredItem = hoveredMonthKey
                ? points.find((p) => p.monthKey === hoveredMonthKey) || null
                : null;

              return (
                <div className="space-y-4">
                  {/* Gráfico responsivo com rolagem horizontal quando há muitos meses */}
                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-full" style={{ width: count > 9 ? `${svgWidth}px` : '100%' }}>
                      <svg
                        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                        className="w-full h-auto block font-sans select-none"
                        role="img"
                        aria-label="Gráfico de faturamento mês a mês empilhado por serviço e peça com linha de total"
                      >
                        <defs>
                          {/* Gradiente Serviços — Âmbar do sistema */}
                          <linearGradient id="rmrServicosGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#FBBF24" />
                            <stop offset="100%" stopColor="#F59E0B" />
                          </linearGradient>

                          {/* Gradiente Peças — Azul-marinho/Slate escuro do sistema */}
                          <linearGradient id="rmrPecasGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#334155" />
                            <stop offset="100%" stopColor="#0F172A" />
                          </linearGradient>
                        </defs>

                        {/* Rótulo vertical do eixo Y */}
                        <text
                          x={16}
                          y={padTop + plotHeight / 2}
                          transform={`rotate(-90 16 ${padTop + plotHeight / 2})`}
                          textAnchor="middle"
                          className="fill-slate-600 text-[11px] font-semibold"
                        >
                          {monthScale.useThousands ? 'R$ (Milhares)' : 'R$ (Valores)'}
                        </text>

                        {/* Linhas de grade horizontais e rótulos do eixo Y */}
                        {monthScale.ticks.map((tick) => {
                          const y = valueToY(tick);
                          return (
                            <g key={tick}>
                              <line
                                x1={padLeft}
                                y1={y}
                                x2={svgWidth - padRight}
                                y2={y}
                                stroke={tick === 0 ? '#94A3B8' : '#E2E8F0'}
                                strokeWidth={tick === 0 ? 1.5 : 1}
                              />
                              <text
                                x={padLeft - 10}
                                y={y + 4}
                                textAnchor="end"
                                className="fill-slate-500 font-mono text-[10.5px] font-medium"
                              >
                                {formatCurrencyAxisLabel(tick, monthScale.useThousands)}
                              </text>
                            </g>
                          );
                        })}

                        {/* Eixo Y vertical */}
                        <line
                          x1={padLeft}
                          y1={padTop}
                          x2={padLeft}
                          y2={baselineY}
                          stroke="#94A3B8"
                          strokeWidth={1.5}
                        />

                        {/* Colunas empilhadas (Serviços embaixo, Peças em cima) */}
                        {points.map((p) => {
                          const isHovered = hoveredMonthKey === p.monthKey;
                          const hasTopRoundForServico = p.pecaH <= 0.5;
                          const r = 6;

                          // Caminho SVG com cantos superiores arredondados
                          const pecaPath =
                            p.pecaH > 0
                              ? `M ${p.x} ${p.pecaY + p.pecaH} L ${p.x} ${p.pecaY + Math.min(r, p.pecaH)} Q ${p.x} ${p.pecaY} ${p.x + Math.min(r, barWidth / 2)} ${p.pecaY} L ${p.x + barWidth - Math.min(r, barWidth / 2)} ${p.pecaY} Q ${p.x + barWidth} ${p.pecaY} ${p.x + barWidth} ${p.pecaY + Math.min(r, p.pecaH)} L ${p.x + barWidth} ${p.pecaY + p.pecaH} Z`
                              : '';

                          const servicoPath =
                            p.servicoH > 0
                              ? hasTopRoundForServico
                                ? `M ${p.x} ${baselineY} L ${p.x} ${p.servicoY + Math.min(r, p.servicoH)} Q ${p.x} ${p.servicoY} ${p.x + Math.min(r, barWidth / 2)} ${p.servicoY} L ${p.x + barWidth - Math.min(r, barWidth / 2)} ${p.servicoY} Q ${p.x + barWidth} ${p.servicoY} ${p.x + barWidth} ${p.servicoY + Math.min(r, p.servicoH)} L ${p.x + barWidth} ${baselineY} Z`
                                : `M ${p.x} ${baselineY} L ${p.x} ${p.servicoY} L ${p.x + barWidth} ${p.servicoY} L ${p.x + barWidth} ${baselineY} Z`
                              : '';

                          return (
                            <g
                              key={p.monthKey}
                              onMouseEnter={() => setHoveredMonthKey(p.monthKey)}
                              onMouseLeave={() => setHoveredMonthKey(null)}
                              className="cursor-pointer transition-opacity duration-150"
                              style={{
                                opacity: hoveredMonthKey && !isHovered ? 0.55 : 1,
                              }}
                            >
                              <title>{`${p.label} — Total: ${formatCurrencyBR(p.total)} | Serviços: ${formatCurrencyBR(p.servicoValor)} (${formatPercentBR(p.servicoPct)}) | Peças: ${formatCurrencyBR(p.pecaValor)} (${formatPercentBR(p.pecaPct)}) | ${p.qtd} lançamento(s)`}</title>

                              {/* Segmento Serviços (base) */}
                              {p.servicoH > 0 && (
                                <path
                                  d={servicoPath}
                                  fill="url(#rmrServicosGrad)"
                                  stroke="#D97706"
                                  strokeWidth={isHovered ? 1.5 : 0.75}
                                />
                              )}

                              {/* Texto dentro de Serviços */}
                              {p.servicoH >= 48 && (
                                <text
                                  x={p.cx}
                                  y={p.servicoY + p.servicoH / 2 - 11}
                                  textAnchor="middle"
                                  className="fill-[#091120] text-[10px]"
                                >
                                  <tspan x={p.cx} dy="0" className="font-semibold">
                                    Serviços:
                                  </tspan>
                                  <tspan x={p.cx} dy="13" className="font-mono font-bold text-[9.5px]">
                                    {formatCurrencyBarLabel(p.servicoValor)}
                                  </tspan>
                                  <tspan x={p.cx} dy="12" className="font-mono text-[9.5px] font-medium">
                                    ({formatWholePercentBR(p.servicoPct)})
                                  </tspan>
                                </text>
                              )}
                              {p.servicoH >= 22 && p.servicoH < 48 && (
                                <text
                                  x={p.cx}
                                  y={p.servicoY + p.servicoH / 2 + 3.5}
                                  textAnchor="middle"
                                  className="fill-[#091120] font-mono text-[9px] font-bold"
                                >
                                  {formatWholePercentBR(p.servicoPct)}
                                </text>
                              )}

                              {/* Segmento Peças (topo) */}
                              {p.pecaH > 0 && (
                                <path
                                  d={pecaPath}
                                  fill="url(#rmrPecasGrad)"
                                  stroke="#091120"
                                  strokeWidth={isHovered ? 1.5 : 0.75}
                                />
                              )}

                              {/* Texto dentro de Peças */}
                              {p.pecaH >= 48 && (
                                <text
                                  x={p.cx}
                                  y={p.pecaY + p.pecaH / 2 - 11}
                                  textAnchor="middle"
                                  className="fill-white text-[10px]"
                                >
                                  <tspan x={p.cx} dy="0" className="font-semibold fill-amber-300">
                                    Peças:
                                  </tspan>
                                  <tspan x={p.cx} dy="13" className="font-mono font-bold text-[9.5px]">
                                    {formatCurrencyBarLabel(p.pecaValor)}
                                  </tspan>
                                  <tspan x={p.cx} dy="12" className="font-mono text-[9.5px] fill-slate-200">
                                    ({formatWholePercentBR(p.pecaPct)})
                                  </tspan>
                                </text>
                              )}
                              {p.pecaH >= 22 && p.pecaH < 48 && (
                                <text
                                  x={p.cx}
                                  y={p.pecaY + p.pecaH / 2 + 3.5}
                                  textAnchor="middle"
                                  className="fill-white font-mono text-[9px] font-bold"
                                >
                                  {formatWholePercentBR(p.pecaPct)}
                                </text>
                              )}

                              {/* Rótulo do mês no eixo X */}
                              <text
                                x={p.cx}
                                y={baselineY + 22}
                                textAnchor="middle"
                                className="fill-slate-700 text-[12px] font-semibold"
                              >
                                {p.xLabel}
                              </text>
                            </g>
                          );
                        })}

                        {/* Linha de tendência Faturamento Total */}
                        {points.length > 1 && (
                          <polyline
                            points={polylinePoints}
                            fill="none"
                            stroke="#091120"
                            strokeWidth={2.5}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            className="pointer-events-none"
                          />
                        )}

                        {/* Pontos e caixas "Total:" acima de cada coluna */}
                        {points.map((p) => {
                          const totalText = formatCurrencyBarLabel(p.total);
                          const badgeW = Math.max(barWidth + 2, totalText.length * 6.9 + 14);
                          const badgeH = 21;
                          const badgeX = p.cx - badgeW / 2;
                          const badgeY = p.topY - 32;
                          const labelY = badgeY - 6;

                          return (
                            <g key={`total-${p.monthKey}`} className="pointer-events-none">
                              {/* Ponto circular no topo da barra */}
                              <circle
                                cx={p.cx}
                                cy={p.topY}
                                r={5.5}
                                fill="#091120"
                                stroke="#FFFFFF"
                                strokeWidth={2.2}
                              />

                              {/* Rótulo "Total:" acima do badge */}
                              <text
                                x={p.cx}
                                y={labelY}
                                textAnchor="middle"
                                className="fill-slate-900 text-[10.5px] font-bold"
                              >
                                Total:
                              </text>

                              {/* Badge escuro com valor total */}
                              <rect
                                x={badgeX}
                                y={badgeY}
                                width={badgeW}
                                height={badgeH}
                                rx={5}
                                fill="#091120"
                              />
                              <text
                                x={p.cx}
                                y={badgeY + 14}
                                textAnchor="middle"
                                className="fill-white font-mono text-[10.5px] font-bold"
                              >
                                {totalText}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>

                  {/* Detalhe rápido ao passar o mouse sobre um mês */}
                  {hoveredItem && (
                    <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900">
                        {hoveredItem.label} ({hoveredItem.qtd} lançamento(s))
                      </span>
                      <div className="flex flex-wrap items-center gap-3 font-mono">
                        <span className="text-amber-800 font-semibold">
                          Serviços: {formatCurrencyBR(hoveredItem.servicoValor)} ({formatPercentBR(hoveredItem.servicoPct)})
                        </span>
                        <span className="text-slate-800 font-semibold">
                          Peças: {formatCurrencyBR(hoveredItem.pecaValor)} ({formatPercentBR(hoveredItem.pecaPct)})
                        </span>
                        <span className="text-slate-950 font-bold">
                          Total: {formatCurrencyBR(hoveredItem.total)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Legenda centralizada na base, seguindo a imagem */}
                  <div className="flex justify-center pt-1">
                    <div className="inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 shadow-xs text-xs font-medium text-slate-700">
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-slate-700 to-slate-950 inline-block" />
                        <span>Peças (Valor e %)</span>
                      </div>
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-amber-400 to-amber-500 inline-block" />
                        <span>Serviços (Valor e %)</span>
                      </div>
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-2 rounded-full bg-[#091120] inline-block" />
                        <span>Faturamento Total</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()
          )}
        </CardContent>
      </Card>
    </div>
  );
};
