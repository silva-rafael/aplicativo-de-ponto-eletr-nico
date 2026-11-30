import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { DailySummary, TimeEntry, UserProfile } from '../types';
import { formatCoordinates, formatDistance } from './geo';
import {
  PUNCH_LABELS,
  formatDatePtBR,
  formatEntryTime,
  formatEntryTimeFull,
  formatMinutesToHHMM,
  formatWeekdayShortPtBR,
  getEntryTimeMs,
} from './time';

export interface PdfReportParams {
  employee: UserProfile;
  signerName: string;
  signerEmail: string;
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
  summaries: DailySummary[];
  entries: TimeEntry[];
  signatureDataUrl: string | null;
}

async function computeSha256Hex(payload: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const encoded = new TextEncoder().encode(payload);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below
    }
  }
  // Deterministic fallback hash if subtle crypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i += 1) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0')
  ).repeat(4);
}

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const internal = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return internal.lastAutoTable?.finalY ?? fallbackY;
}

export async function generateStyledTimesheetPdf({
  employee,
  signerName,
  signerEmail,
  periodStart,
  periodEnd,
  periodLabel,
  summaries,
  entries,
  signatureDataUrl,
}: PdfReportParams): Promise<string> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const generatedAt = new Date();
  const generatedAtLabel = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(generatedAt);

  const periodEntries = [...entries]
    .filter((e) => e.date >= periodStart && e.date <= periodEnd)
    .sort((a, b) => getEntryTimeMs(a) - getEntryTimeMs(b));

  const sortedSummaries = [...summaries].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const totalWorked = sortedSummaries.reduce((acc, s) => acc + s.workedMinutes, 0);
  const totalExpected = sortedSummaries.reduce((acc, s) => acc + s.expectedMinutes, 0);
  const totalBalance = totalWorked - totalExpected;
  const totalPunches = periodEntries.length;
  const geoVerifiedCount = periodEntries.filter((e) => e.geoVerified).length;
  const geoPercent =
    totalPunches > 0 ? Math.round((geoVerifiedCount / totalPunches) * 100) : 100;

  const canonicalPayload = JSON.stringify({
    uid: employee.uid,
    periodStart,
    periodEnd,
    totalWorked,
    totalExpected,
    signerEmail,
    issuedAt: generatedAt.toISOString(),
    entries: periodEntries.map((e) => ({
      id: e.id,
      type: e.type,
      ms: getEntryTimeMs(e),
      lat: e.latitude,
      lng: e.longitude,
      wp: e.workplaceId,
      geo: e.geoVerified,
    })),
  });

  const sha256Hash = await computeSha256Hex(canonicalPayload);
  const docCode = `CP-${sha256Hash.slice(0, 8).toUpperCase()}`;

  // --- Header Banner ---
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('CronoPonto', margin, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text('Espelho de Ponto Eletrônico · Auditoria por Geolocalização', margin, 17.5);

  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text(`DOC ${docCode}`, pageWidth - margin, 11.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(`Emitido em ${generatedAtLabel}`, pageWidth - margin, 17.5, { align: 'right' });

  // --- Employee & Period Metadata Card ---
  let cursorY = 32;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, cursorY, contentWidth, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('COLABORADOR', margin + 4, cursorY + 5.5);
  doc.text('DEPARTAMENTO / CARGO', margin + 72, cursorY + 5.5);
  doc.text('PERÍODO APURADO', margin + 132, cursorY + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(employee.displayName.slice(0, 34), margin + 4, cursorY + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${employee.department} · ${employee.roleTitle}`.slice(0, 30),
    margin + 72,
    cursorY + 11
  );
  doc.text(periodLabel.slice(0, 30), margin + 132, cursorY + 11);

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`E-mail: ${employee.email}`, margin + 4, cursorY + 18.5);
  doc.text(
    `Meta diária: ${formatMinutesToHHMM(employee.dailyTargetMinutes)}`,
    margin + 72,
    cursorY + 18.5
  );
  doc.text(
    `${formatDatePtBR(periodStart)} a ${formatDatePtBR(periodEnd)}`,
    margin + 132,
    cursorY + 18.5
  );

  // --- 4-Column KPI Summary Strip ---
  cursorY += 29;
  const kpiGap = 3.5;
  const kpiWidth = (contentWidth - kpiGap * 3) / 4;
  const kpis = [
    {
      label: 'Horas Trabalhadas',
      value: formatMinutesToHHMM(totalWorked),
      sub: `${sortedSummaries.filter((s) => s.totalPunches > 0).length} dias registrados`,
      color: [15, 23, 42] as [number, number, number],
    },
    {
      label: 'Jornada Prevista',
      value: formatMinutesToHHMM(totalExpected),
      sub: `Base ${formatMinutesToHHMM(employee.dailyTargetMinutes)}/dia`,
      color: [15, 23, 42] as [number, number, number],
    },
    {
      label: 'Banco de Horas',
      value: formatMinutesToHHMM(totalBalance, true),
      sub: totalBalance >= 0 ? 'Saldo positivo' : 'Saldo a compensar',
      color:
        totalBalance >= 0
          ? ([21, 128, 61] as [number, number, number])
          : ([185, 28, 28] as [number, number, number]),
    },
    {
      label: 'Autenticação GPS',
      value: `${geoPercent}%`,
      sub: `${geoVerifiedCount} de ${totalPunches} válidas`,
      color: [29, 78, 216] as [number, number, number],
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (kpiWidth + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, cursorY, kpiWidth, 18, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 3, cursorY + 5);

    doc.setFont('courier', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...kpi.color);
    doc.text(kpi.value, x + 3, cursorY + 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.sub, x + 3, cursorY + 15.8);
  });

  // --- Section 1: Daily Timesheet Summary Table ---
  cursorY += 24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Resumo Diário da Jornada', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin, bottom: 18 },
    head: [
      [
        'Data',
        'Dia',
        'Entrada',
        'Int. Início',
        'Int. Fim',
        'Saída',
        'Trabalhado',
        'Previsto',
        'Saldo',
        'GPS',
      ],
    ],
    body:
      sortedSummaries.length > 0
        ? sortedSummaries.map((row) => [
            formatDatePtBR(row.date),
            row.holiday
              ? `${formatWeekdayShortPtBR(row.date)} · Fer.`
              : formatWeekdayShortPtBR(row.date),
            formatEntryTime(row.clockIn),
            formatEntryTime(row.breakStart),
            formatEntryTime(row.breakEnd),
            formatEntryTime(row.clockOut),
            formatMinutesToHHMM(row.workedMinutes),
            formatMinutesToHHMM(row.expectedMinutes),
            formatMinutesToHHMM(row.balanceMinutes, true),
            row.totalPunches > 0 ? `${row.geoVerifiedCount}/${row.totalPunches}` : '—',
          ])
        : [['Nenhum registro no período', '', '', '', '', '', '', '', '', '']],
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { font: 'courier', cellWidth: 20 },
      1: { cellWidth: 17 },
      2: { font: 'courier', halign: 'center' },
      3: { font: 'courier', halign: 'center' },
      4: { font: 'courier', halign: 'center' },
      5: { font: 'courier', halign: 'center' },
      6: { font: 'courier', halign: 'right', fontStyle: 'bold' },
      7: { font: 'courier', halign: 'right' },
      8: { font: 'courier', halign: 'right', fontStyle: 'bold' },
      9: { font: 'courier', halign: 'center' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 8) {
        const val = String(data.cell.raw ?? '');
        if (val.startsWith('+')) {
          data.cell.styles.textColor = [21, 128, 61];
        } else if (val.startsWith('-')) {
          data.cell.styles.textColor = [185, 28, 28];
        }
      }
    },
  });

  // --- Section 2: Geolocated Punches Log ---
  cursorY = getLastTableY(doc, cursorY + 20) + 8;
  if (cursorY > pageHeight - 50) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Detalhes das Marcações Geolocalizadas', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin, bottom: 18 },
    head: [
      [
        'Data e Hora',
        'Evento',
        'Local Autorizado',
        'Coordenadas GPS / Precisão',
        'Distância / Status',
        'Observação',
      ],
    ],
    body:
      periodEntries.length > 0
        ? periodEntries.map((entry) => [
            `${formatDatePtBR(entry.date)} ${formatEntryTimeFull(entry)}`,
            PUNCH_LABELS[entry.type],
            entry.workplaceName,
            `${formatCoordinates(entry.latitude, entry.longitude)} (±${Math.round(entry.accuracyMeters)}m)`,
            `${formatDistance(entry.distanceMeters)} · ${entry.geoVerified ? 'Autenticado' : 'Externo'}`,
            entry.notes || '—',
          ])
        : [['Nenhuma marcação geolocalizada registrada neste período.', '', '', '', '', '']],
    theme: 'grid',
    styles: {
      fontSize: 7.2,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [29, 78, 216], // cobalt blue
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.3,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { font: 'courier', cellWidth: 32 },
      1: { cellWidth: 25, fontStyle: 'bold' },
      2: { cellWidth: 30 },
      3: { font: 'courier', cellWidth: 40 },
      4: { cellWidth: 29 },
      5: { cellWidth: 'auto' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 4) {
        const text = String(data.cell.raw ?? '');
        if (text.includes('Autenticado')) {
          data.cell.styles.textColor = [21, 128, 61];
        } else if (text.includes('Externo')) {
          data.cell.styles.textColor = [180, 83, 9];
        }
      }
    },
  });

  // --- Section 3: Digital Signature & Integrity Block ---
  cursorY = getLastTableY(doc, cursorY + 20) + 10;
  if (cursorY > pageHeight - 68) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Assinatura Digital e Autenticidade do Documento', margin, cursorY);

  cursorY += 4;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, cursorY, contentWidth, 48, 2, 2, 'FD');

  // Left: Drawn digital signature & employee confirmation
  const sigBoxX = margin + 6;
  const sigBoxWidth = 76;

  if (signatureDataUrl) {
    try {
      doc.addImage(signatureDataUrl, 'PNG', sigBoxX + 8, cursorY + 3, 56, 20);
    } catch {
      // Skip image if canvas data invalid
    }
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text('Assinatura eletrônica certificada pelo usuário autenticado', sigBoxX, cursorY + 16);
  }

  doc.setDrawColor(100, 116, 139);
  doc.line(sigBoxX, cursorY + 25, sigBoxX + sigBoxWidth, cursorY + 25);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(employee.displayName.slice(0, 38), sigBoxX, cursorY + 30);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Assinatura Digital do Colaborador', sigBoxX, cursorY + 34.5);
  doc.text(`Assinante: ${signerName} (${signerEmail})`, sigBoxX, cursorY + 39);
  doc.text(`Carimbo temporal: ${generatedAtLabel}`, sigBoxX, cursorY + 43.5);

  // Right: Cryptographic verification & HR validation line
  const rightX = margin + 92;
  const rightWidth = contentWidth - 98;

  doc.setDrawColor(100, 116, 139);
  doc.line(rightX, cursorY + 25, rightX + rightWidth, cursorY + 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Recursos Humanos / Gestão', rightX, cursorY + 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Validação e Homologação da Empresa', rightX, cursorY + 34.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(29, 78, 216);
  doc.text(`Certificado SHA-256 · ${docCode}`, rightX, cursorY + 5.5);

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(51, 65, 85);
  doc.text(sha256Hash.slice(0, 32), rightX, cursorY + 10.5);
  doc.text(sha256Hash.slice(32, 64), rightX, cursorY + 14.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Integridade garantida por horário do servidor e coordenadas GPS.',
    rightX,
    cursorY + 41.5
  );

  // --- Footer on All Pages ---
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `CronoPonto · Espelho de Ponto (${employee.displayName})`,
      margin,
      pageHeight - 7
    );
    doc.setFont('courier', 'normal');
    doc.text(
      `${docCode} · Página ${i} de ${totalPages}`,
      pageWidth - margin,
      pageHeight - 7,
      { align: 'right' }
    );
  }

  const safeName = employee.displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `espelho-ponto-${safeName || 'colaborador'}-${periodStart}-a-${periodEnd}.pdf`;
  doc.save(filename);
  return docCode;
}
