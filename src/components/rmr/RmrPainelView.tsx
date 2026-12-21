import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LayoutDashboard,
  Calendar,
  FilterX,
  Wrench,
  Package,
  DollarSign,
  CalendarDays,
  Users,
  Building2,
  CreditCard,
  ArrowLeftRight,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import type { RmrLancamento, RmrRecebimento, RmrStoreData } from '../../types/rmr';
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

const computeNiceScale = (maxValue: number, headroomFactor = 1.28) => {
  if (maxValue <= 0) {
    return {
      maxTick: 1000,
      ticks: [0, 250, 500, 750, 1000],
      useThousands: false,
    };
  }

  // Espaço extra no topo para acomodar os rótulos/badges sem cortar
  const targetMax = maxValue * headroomFactor;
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
  const [hoveredOrgaoKey, setHoveredOrgaoKey] = useState<string | null>(null);
  const [hoveredCartaoKey, setHoveredCartaoKey] = useState<string | null>(null);
  const [hoveredCompMonthKey, setHoveredCompMonthKey] = useState<string | null>(null);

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

  const clientesMap = useMemo(
    () => new Map(rmrData.clientes.map((c) => [c.id, c.nome])),
    [rmrData.clientes]
  );

  const orgaosMap = useMemo(
    () => new Map(rmrData.orgaos.map((o) => [o.id, o.nome])),
    [rmrData.orgaos]
  );

  const cartoesMap = useMemo(
    () => new Map(rmrData.cartoes.map((c) => [c.id, c.nome])),
    [rmrData.cartoes]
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

  const filteredRecebimentos = useMemo(() => {
    return (rmrData.recebimentos || []).filter((rec: RmrRecebimento) => {
      if (filterDataInicio && rec.data < filterDataInicio) return false;
      if (filterDataFim && rec.data > filterDataFim) return false;
      return true;
    });
  }, [rmrData.recebimentos, filterDataInicio, filterDataFim]);

  const monthlyComparison = useMemo(() => {
    const byMonth = new Map<
      string,
      { monthKey: string; faturado: number; recebido: number }
    >();

    for (const lanc of filteredLancamentos) {
      const valor = Number.isFinite(lanc.valorFaturamento) ? lanc.valorFaturamento : 0;
      const monthKey = lanc.data && lanc.data.length >= 7 ? lanc.data.slice(0, 7) : 'sem-data';
      const existing = byMonth.get(monthKey);
      if (existing) {
        existing.faturado += valor;
      } else {
        byMonth.set(monthKey, { monthKey, faturado: valor, recebido: 0 });
      }
    }

    for (const rec of filteredRecebimentos) {
      const valor = Number.isFinite(rec.valor) ? rec.valor : 0;
      const monthKey = rec.data && rec.data.length >= 7 ? rec.data.slice(0, 7) : 'sem-data';
      const existing = byMonth.get(monthKey);
      if (existing) {
        existing.recebido += valor;
      } else {
        byMonth.set(monthKey, { monthKey, faturado: 0, recebido: valor });
      }
    }

    const items = Array.from(byMonth.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((m) => ({
        ...m,
        label: m.monthKey === 'sem-data' ? 'Sem data' : formatMonthLabelBR(m.monthKey),
        shortLabel: m.monthKey === 'sem-data' ? 'S/ data' : formatMonthShortBR(m.monthKey),
      }));

    const maxValue = items.reduce(
      (max, m) => Math.max(max, m.faturado, m.recebido),
      0
    );

    return { items, maxValue };
  }, [filteredLancamentos, filteredRecebimentos]);

  const compScale = useMemo(
    () => computeNiceScale(monthlyComparison.maxValue, 1.18),
    [monthlyComparison.maxValue]
  );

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

    const byClient = new Map<
      string,
      {
        clientKey: string;
        nome: string;
        total: number;
        servicoValor: number;
        pecaValor: number;
        qtd: number;
      }
    >();

    const byOrgao = new Map<
      string,
      {
        orgaoKey: string;
        nome: string;
        total: number;
        servicoValor: number;
        pecaValor: number;
      }
    >();

    const byCartao = new Map<
      string,
      {
        cartaoKey: string;
        nome: string;
        total: number;
        servicoValor: number;
        pecaValor: number;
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

      const clientNome =
        clientesMap.get(lanc.clienteId) || lanc.clienteNome || 'Não informado';
      const clientKey =
        lanc.clienteId || normalizeText(clientNome) || 'nao-informado';
      const existingClient = byClient.get(clientKey);
      if (existingClient) {
        existingClient.total += valor;
        existingClient.qtd += 1;
        if (categoria === 'peca') {
          existingClient.pecaValor += valor;
        } else {
          existingClient.servicoValor += valor;
        }
      } else {
        byClient.set(clientKey, {
          clientKey,
          nome: clientNome,
          total: valor,
          servicoValor: categoria === 'servico' ? valor : 0,
          pecaValor: categoria === 'peca' ? valor : 0,
          qtd: 1,
        });
      }

      const orgaoNome =
        orgaosMap.get(lanc.orgaoId) || lanc.orgaoNome || 'Não informado';
      const orgaoKey =
        lanc.orgaoId || normalizeText(orgaoNome) || 'nao-informado';
      const existingOrgao = byOrgao.get(orgaoKey);
      if (existingOrgao) {
        existingOrgao.total += valor;
        if (categoria === 'peca') {
          existingOrgao.pecaValor += valor;
        } else {
          existingOrgao.servicoValor += valor;
        }
      } else {
        byOrgao.set(orgaoKey, {
          orgaoKey,
          nome: orgaoNome,
          total: valor,
          servicoValor: categoria === 'servico' ? valor : 0,
          pecaValor: categoria === 'peca' ? valor : 0,
        });
      }

      const cartaoNome =
        cartoesMap.get(lanc.tipoCartaoId) || lanc.tipoCartaoNome || 'Não informado';
      const cartaoKey =
        lanc.tipoCartaoId || normalizeText(cartaoNome) || 'nao-informado';
      const existingCartao = byCartao.get(cartaoKey);
      if (existingCartao) {
        existingCartao.total += valor;
        if (categoria === 'peca') {
          existingCartao.pecaValor += valor;
        } else {
          existingCartao.servicoValor += valor;
        }
      } else {
        byCartao.set(cartaoKey, {
          cartaoKey,
          nome: cartaoNome,
          total: valor,
          servicoValor: categoria === 'servico' ? valor : 0,
          pecaValor: categoria === 'peca' ? valor : 0,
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

    const clients = Array.from(byClient.values())
      .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((c) => ({
        ...c,
        servicoPct: c.total > 0 ? (c.servicoValor / c.total) * 100 : 0,
        pecaPct: c.total > 0 ? (c.pecaValor / c.total) * 100 : 0,
      }));

    const orgaos = Array.from(byOrgao.values())
      .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((o) => ({
        ...o,
        servicoPct: o.total > 0 ? (o.servicoValor / o.total) * 100 : 0,
        pecaPct: o.total > 0 ? (o.pecaValor / o.total) * 100 : 0,
      }));

    const cartoes = Array.from(byCartao.values())
      .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((c) => ({
        ...c,
        servicoPct: c.total > 0 ? (c.servicoValor / c.total) * 100 : 0,
        pecaPct: c.total > 0 ? (c.pecaValor / c.total) * 100 : 0,
      }));

    const maxMonthTotal = monthly.reduce((max, m) => Math.max(max, m.total), 0);
    const maxOrgaoTotal = orgaos.reduce((max, o) => Math.max(max, o.total), 0);
    const maxCartaoTotal = cartoes.reduce((max, c) => Math.max(max, c.total), 0);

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
      clients,
      orgaos,
      cartoes,
      maxMonthTotal,
      maxOrgaoTotal,
      maxCartaoTotal,
    };
  }, [filteredLancamentos, servicosMap, clientesMap, orgaosMap, cartoesMap]);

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

      {/* Faturado x Recebido (Mês a Mês) — Duas colunas lado a lado */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-amber-600" />
              <span>Faturado x Recebido (Mês a Mês)</span>
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {monthlyComparison.items.length} mês(es)
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          {monthlyComparison.items.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {hasActiveFilters
                ? 'Nenhum faturamento ou recebimento encontrado no período selecionado.'
                : 'Nenhum lançamento ou recebimento registrado ainda.'}
            </div>
          ) : (
            (() => {
              const count = monthlyComparison.items.length;
              const padLeft = compScale.useThousands ? 92 : 84;
              const padRight = 28;
              const padTop = 36;
              const padBottom = 38;
              const plotHeight = 290;
              const slotWidth = count <= 5 ? 176 : count <= 8 ? 160 : 148;
              const plotWidth = Math.max(count * slotWidth, 640);
              const stepWidth = plotWidth / count;
              const barGap = 14;
              const barW = Math.min(Math.max((stepWidth - 36) / 2, 34), 56);
              const svgWidth = padLeft + plotWidth + padRight;
              const svgHeight = padTop + plotHeight + padBottom;
              const baselineY = padTop + plotHeight;

              const valueToY = (val: number) =>
                baselineY - (compScale.maxTick > 0 ? (val / compScale.maxTick) * plotHeight : 0);

              const r = 5;

              const buildRoundedTopBar = (x: number, y: number, w: number, h: number) => {
                if (h <= 0) return '';
                const ry = Math.min(r, h);
                const rx = Math.min(r, w / 2);
                return `M ${x} ${baselineY} L ${x} ${y + ry} Q ${x} ${y} ${x + rx} ${y} L ${x + w - rx} ${y} Q ${x + w} ${y} ${x + w} ${y + ry} L ${x + w} ${baselineY} Z`;
              };

              return (
                <div className="space-y-4">
                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-full" style={{ width: count > 6 ? `${svgWidth}px` : '100%' }}>
                      <svg
                        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                        className="w-full h-auto block font-sans select-none"
                        role="img"
                        aria-label="Gráfico comparativo mês a mês de faturado e recebido"
                      >
                        <defs>
                          <linearGradient id="rmrCompFaturadoGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#334155" />
                            <stop offset="100%" stopColor="#0F172A" />
                          </linearGradient>
                          <linearGradient id="rmrCompRecebidoGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#FBBF24" />
                            <stop offset="100%" stopColor="#F59E0B" />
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
                          {compScale.useThousands ? 'R$ (Milhares)' : 'R$ (Valores)'}
                        </text>

                        {/* Linhas de grade horizontais e rótulos do eixo Y */}
                        {compScale.ticks.map((tick) => {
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
                                {formatCurrencyAxisLabel(tick, compScale.useThousands)}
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

                        {/* Pares de colunas (Faturado x Recebido) */}
                        {monthlyComparison.items.map((m, idx) => {
                          const cx = padLeft + idx * stepWidth + stepWidth / 2;
                          const groupW = barW * 2 + barGap;
                          const fatX = cx - groupW / 2;
                          const recX = fatX + barW + barGap;

                          const fatH =
                            compScale.maxTick > 0
                              ? (m.faturado / compScale.maxTick) * plotHeight
                              : 0;
                          const recH =
                            compScale.maxTick > 0
                              ? (m.recebido / compScale.maxTick) * plotHeight
                              : 0;

                          const fatY = baselineY - fatH;
                          const recY = baselineY - recH;
                          const isHovered = hoveredCompMonthKey === m.monthKey;

                          return (
                            <g
                              key={m.monthKey}
                              onMouseEnter={() => setHoveredCompMonthKey(m.monthKey)}
                              onMouseLeave={() => setHoveredCompMonthKey(null)}
                              className="cursor-pointer transition-opacity duration-150"
                              style={{
                                opacity: hoveredCompMonthKey && !isHovered ? 0.55 : 1,
                              }}
                            >
                              <title>{`${m.label} — Faturado: ${formatCurrencyBR(m.faturado)} | Recebido: ${formatCurrencyBR(m.recebido)}`}</title>

                              {/* Coluna Faturado */}
                              {fatH > 0 && (
                                <path
                                  d={buildRoundedTopBar(fatX, fatY, barW, fatH)}
                                  fill="url(#rmrCompFaturadoGrad)"
                                  stroke="#091120"
                                  strokeWidth={isHovered ? 1.5 : 0.75}
                                />
                              )}
                              <text
                                x={fatX + barW / 2}
                                y={(fatH > 0 ? fatY : baselineY) - 7}
                                textAnchor="middle"
                                className="fill-slate-900 font-mono text-[9.5px] font-bold"
                              >
                                {formatCurrencyBarLabel(m.faturado)}
                              </text>

                              {/* Coluna Recebido */}
                              {recH > 0 && (
                                <path
                                  d={buildRoundedTopBar(recX, recY, barW, recH)}
                                  fill="url(#rmrCompRecebidoGrad)"
                                  stroke="#D97706"
                                  strokeWidth={isHovered ? 1.5 : 0.75}
                                />
                              )}
                              <text
                                x={recX + barW / 2}
                                y={(recH > 0 ? recY : baselineY) - 7}
                                textAnchor="middle"
                                className="fill-amber-800 font-mono text-[9.5px] font-bold"
                              >
                                {formatCurrencyBarLabel(m.recebido)}
                              </text>

                              {/* Rótulo mês/ano no eixo X */}
                              <text
                                x={cx}
                                y={baselineY + 22}
                                textAnchor="middle"
                                className="fill-slate-700 text-[12px] font-semibold"
                              >
                                {m.shortLabel}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>

                  {/* Legenda centralizada na base */}
                  <div className="flex justify-center pt-1">
                    <div className="inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 shadow-xs text-xs font-medium text-slate-700">
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-slate-700 to-slate-950 inline-block" />
                        <span>Faturado</span>
                      </div>
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-amber-400 to-amber-500 inline-block" />
                        <span>Recebido</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()
          )}
        </CardContent>
      </Card>

      {/* Faturamento por Cliente */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-600" />
              <span>Faturamento por Cliente</span>
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {summary.clients.length} cliente(s)
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {summary.clients.length === 0 ? (
            <div className="py-12 px-4 text-center text-sm text-slate-500">
              {hasActiveFilters
                ? 'Nenhum faturamento por cliente encontrado no período selecionado.'
                : 'Nenhum lançamento registrado ainda.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <th className="py-3 px-4 sm:px-5">Cliente</th>
                    <th className="py-3 px-4 text-right">Serviço</th>
                    <th className="py-3 px-4 text-right">Peça</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Total Comprado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {summary.clients.map((client) => (
                    <tr
                      key={client.clientKey}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3 px-4 sm:px-5">
                        <p className="font-semibold text-slate-900">{client.nome}</p>
                      </td>
                      <td className="py-3 px-4 text-right align-middle">
                        <p className="font-mono font-semibold text-amber-800 whitespace-nowrap">
                          {formatCurrencyBR(client.servicoValor)}
                        </p>
                        <p className="text-[11px] font-mono text-amber-700/80">
                          {formatPercentBR(client.servicoPct)}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right align-middle">
                        <p className="font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {formatCurrencyBR(client.pecaValor)}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {formatPercentBR(client.pecaPct)}
                        </p>
                      </td>
                      <td className="py-3 px-4 sm:px-5 text-right align-middle">
                        <p className="font-mono font-bold text-slate-950 whitespace-nowrap">
                          {formatCurrencyBR(client.total)}
                        </p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Faturamento por Órgão — Colunas Empilhadas Horizontais */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-600" />
              <span>Faturamento por Órgão</span>
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {summary.orgaos.length} órgão(s)
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          {summary.orgaos.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {hasActiveFilters
                ? 'Nenhum faturamento por órgão encontrado no período selecionado.'
                : 'Nenhum lançamento registrado ainda.'}
            </div>
          ) : (
            <div className="space-y-4">
                  <div className="space-y-3.5">
                    {summary.orgaos.map((orgao) => {
                      const isHovered = hoveredOrgaoKey === orgao.orgaoKey;
                      const barWidthPct =
                        summary.maxOrgaoTotal > 0
                          ? (orgao.total / summary.maxOrgaoTotal) * 100
                          : 0;
                      const servicoInsidePct =
                        orgao.total > 0 ? (orgao.servicoValor / orgao.total) * 100 : 0;
                      const pecaInsidePct =
                        orgao.total > 0 ? (orgao.pecaValor / orgao.total) * 100 : 0;
                      const showServicoLabel =
                        barWidthPct * (servicoInsidePct / 100) >= 18;
                      const showPecaLabel =
                        barWidthPct * (pecaInsidePct / 100) >= 18;

                      return (
                        <div
                          key={orgao.orgaoKey}
                          onMouseEnter={() => setHoveredOrgaoKey(orgao.orgaoKey)}
                          onMouseLeave={() => setHoveredOrgaoKey(null)}
                          className="group space-y-1.5 transition-opacity duration-150"
                          style={{
                            opacity: hoveredOrgaoKey && !isHovered ? 0.6 : 1,
                          }}
                          title={`${orgao.nome} — Total: ${formatCurrencyBR(orgao.total)} | Serviços: ${formatCurrencyBR(orgao.servicoValor)} (${formatPercentBR(orgao.servicoPct)}) | Peças: ${formatCurrencyBR(orgao.pecaValor)} (${formatPercentBR(orgao.pecaPct)})`}
                        >
                          {/* Cabeçalho da linha: Nome do Órgão + Total */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs sm:text-sm font-semibold text-slate-900">
                              {orgao.nome}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-md bg-[#091120] text-white font-mono text-xs font-bold whitespace-nowrap">
                              Total: {formatCurrencyBR(orgao.total)}
                            </span>
                          </div>

                          {/* Barra horizontal empilhada (Serviços + Peças) */}
                          <div className="w-full h-9 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden">
                            <div
                              className="h-full flex transition-all duration-300"
                              style={{ width: `${Math.max(barWidthPct, orgao.total > 0 ? 1 : 0)}%` }}
                            >
                              {orgao.servicoValor > 0 && (
                                <div
                                  className="h-full bg-gradient-to-b from-amber-400 to-amber-500 border-r border-amber-600/30 flex items-center justify-center overflow-hidden px-1.5"
                                  style={{ width: `${servicoInsidePct}%` }}
                                >
                                  {showServicoLabel && (
                                    <span className="text-[11px] font-mono font-bold text-[#091120] whitespace-nowrap truncate">
                                      {formatWholePercentBR(orgao.servicoPct)}
                                    </span>
                                  )}
                                </div>
                              )}
                              {orgao.pecaValor > 0 && (
                                <div
                                  className="h-full bg-gradient-to-b from-slate-700 to-slate-950 flex items-center justify-center overflow-hidden px-1.5"
                                  style={{ width: `${pecaInsidePct}%` }}
                                >
                                  {showPecaLabel && (
                                    <span className="text-[11px] font-mono font-bold text-white whitespace-nowrap truncate">
                                      {formatWholePercentBR(orgao.pecaPct)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Valores detalhados de Serviço e Peça abaixo da barra */}
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono">
                            <span className="text-amber-800 font-semibold">
                              Serviços: {formatCurrencyBR(orgao.servicoValor)} ({formatPercentBR(orgao.servicoPct)})
                            </span>
                            <span className="text-slate-700 font-semibold">
                              Peças: {formatCurrencyBR(orgao.pecaValor)} ({formatPercentBR(orgao.pecaPct)})
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Legenda centralizada na base */}
                  <div className="flex justify-center pt-1">
                    <div className="inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 shadow-xs text-xs font-medium text-slate-700">
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-amber-400 to-amber-500 inline-block" />
                        <span>Serviços (Valor e %)</span>
                      </div>
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-slate-700 to-slate-950 inline-block" />
                        <span>Peças (Valor e %)</span>
                      </div>
                      <div className="inline-flex items-center gap-2">
                        <span className="w-5 h-2 rounded-full bg-[#091120] inline-block" />
                        <span>Faturamento Total</span>
                      </div>
                    </div>
                  </div>
                </div>
          )}
        </CardContent>
      </Card>

      {/* Faturamento por Cartão — Colunas Empilhadas Horizontais */}
      <Card variant="glass" className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 pb-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-amber-600" />
              <span>Faturamento por Cartão</span>
            </CardTitle>
            <span className="text-xs text-slate-500 font-mono">
              {summary.cartoes.length} cartão(ões)
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          {summary.cartoes.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {hasActiveFilters
                ? 'Nenhum faturamento por cartão encontrado no período selecionado.'
                : 'Nenhum lançamento registrado ainda.'}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-3.5">
                {summary.cartoes.map((cartao) => {
                  const isHovered = hoveredCartaoKey === cartao.cartaoKey;
                  const barWidthPct =
                    summary.maxCartaoTotal > 0
                      ? (cartao.total / summary.maxCartaoTotal) * 100
                      : 0;
                  const servicoInsidePct =
                    cartao.total > 0 ? (cartao.servicoValor / cartao.total) * 100 : 0;
                  const pecaInsidePct =
                    cartao.total > 0 ? (cartao.pecaValor / cartao.total) * 100 : 0;
                  const showServicoLabel =
                    barWidthPct * (servicoInsidePct / 100) >= 18;
                  const showPecaLabel =
                    barWidthPct * (pecaInsidePct / 100) >= 18;

                  return (
                    <div
                      key={cartao.cartaoKey}
                      onMouseEnter={() => setHoveredCartaoKey(cartao.cartaoKey)}
                      onMouseLeave={() => setHoveredCartaoKey(null)}
                      className="group space-y-1.5 transition-opacity duration-150"
                      style={{
                        opacity: hoveredCartaoKey && !isHovered ? 0.6 : 1,
                      }}
                      title={`${cartao.nome} — Total: ${formatCurrencyBR(cartao.total)} | Serviços: ${formatCurrencyBR(cartao.servicoValor)} (${formatPercentBR(cartao.servicoPct)}) | Peças: ${formatCurrencyBR(cartao.pecaValor)} (${formatPercentBR(cartao.pecaPct)})`}
                    >
                      {/* Cabeçalho da linha: Tipo de Cartão + Total */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-semibold text-slate-900">
                          {cartao.nome}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-md bg-[#091120] text-white font-mono text-xs font-bold whitespace-nowrap">
                          Total: {formatCurrencyBR(cartao.total)}
                        </span>
                      </div>

                      {/* Barra horizontal empilhada (Serviços + Peças) */}
                      <div className="w-full h-9 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden">
                        <div
                          className="h-full flex transition-all duration-300"
                          style={{ width: `${Math.max(barWidthPct, cartao.total > 0 ? 1 : 0)}%` }}
                        >
                          {cartao.servicoValor > 0 && (
                            <div
                              className="h-full bg-gradient-to-b from-amber-400 to-amber-500 border-r border-amber-600/30 flex items-center justify-center overflow-hidden px-1.5"
                              style={{ width: `${servicoInsidePct}%` }}
                            >
                              {showServicoLabel && (
                                <span className="text-[11px] font-mono font-bold text-[#091120] whitespace-nowrap truncate">
                                  {formatWholePercentBR(cartao.servicoPct)}
                                </span>
                              )}
                            </div>
                          )}
                          {cartao.pecaValor > 0 && (
                            <div
                              className="h-full bg-gradient-to-b from-slate-700 to-slate-950 flex items-center justify-center overflow-hidden px-1.5"
                              style={{ width: `${pecaInsidePct}%` }}
                            >
                              {showPecaLabel && (
                                <span className="text-[11px] font-mono font-bold text-white whitespace-nowrap truncate">
                                  {formatWholePercentBR(cartao.pecaPct)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Valores detalhados de Serviço e Peça abaixo da barra */}
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono">
                        <span className="text-amber-800 font-semibold">
                          Serviços: {formatCurrencyBR(cartao.servicoValor)} ({formatPercentBR(cartao.servicoPct)})
                        </span>
                        <span className="text-slate-700 font-semibold">
                          Peças: {formatCurrencyBR(cartao.pecaValor)} ({formatPercentBR(cartao.pecaPct)})
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Legenda centralizada na base */}
              <div className="flex justify-center pt-1">
                <div className="inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 shadow-xs text-xs font-medium text-slate-700">
                  <div className="inline-flex items-center gap-2">
                    <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-amber-400 to-amber-500 inline-block" />
                    <span>Serviços (Valor e %)</span>
                  </div>
                  <div className="inline-flex items-center gap-2">
                    <span className="w-5 h-3 rounded-xs bg-gradient-to-b from-slate-700 to-slate-950 inline-block" />
                    <span>Peças (Valor e %)</span>
                  </div>
                  <div className="inline-flex items-center gap-2">
                    <span className="w-5 h-2 rounded-full bg-[#091120] inline-block" />
                    <span>Faturamento Total</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
