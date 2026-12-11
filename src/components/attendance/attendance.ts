import { Component, OnInit } from '@angular/core';
import { CommonModule, formatDate } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Database from '@tauri-apps/plugin-sql';
import { message, save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';

export type SessionType = 'MORNING' | 'EVENING';
export type LetterheadTheme = 'royal-navy' | 'emerald-mint' | 'terracotta-warm' | 'slate-minimal';

export interface LetterheadProfile {
  id?: number;
  letterhead_name: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  ref_prefix: string;
  theme: LetterheadTheme;
  signatory_name: string;
  signatory_role: string;
}

export interface SessionState {
  status: string;
  existingentry: boolean;
}

export interface SummaryEntry {
  status: string;
  sessionCount: number;
  totalDays: number;
}

export interface DayReportEntry {
  date: string;
  dayType: string;
  days: number;
}

export interface CalendarCell {
  isoDate: string;
  dayNumber: number;
  inMonth: boolean;
}

export class DayAttendanceCard {
  userno: string = '';
  lineno: string = '';
  date: string = '';
  day: string = '';
  enabled: boolean = true;
  morning: SessionState = { status: 'NO ENTRY', existingentry: false };
  evening: SessionState = { status: 'NO ENTRY', existingentry: false };
}

@Component({
  selector: 'app-attendance',
  imports: [FormsModule, CommonModule],
  templateUrl: './attendance.html',
  styleUrl: './attendance.css',
})
export class Attendance implements OnInit {
  selectedlineno: string = '';
  selectedlinename: string = '';
  selectedlinedays: string = '';
  selectedusername: string = '';
  selecteduserno: string = '';
  currscreen: string = 'init';
  entryDate: string = '';
  viewDate: string = '';
  linedrops: any[] = [];
  userdrops: any[] = [];
  attendances: DayAttendanceCard[] = [];
  isSaving: boolean = false;
  existingEntries: SummaryEntry[] = [];
  absentDays: DayReportEntry[] = [];
  presentDays: DayReportEntry[] = [];

  // Saved letterheads from SQLite
  letterheads: LetterheadProfile[] = [];
  selectedLetterheadId: number | null = null;
  activeLetterhead: LetterheadProfile | null = null;

  // Calendar picker state for quick month & year jumps
  activePicker: 'entry' | 'view' | null = null;
  pickerYear: number = new Date().getFullYear();
  pickerMonth: number = new Date().getMonth();
  calendarCells: CalendarCell[] = [];
  yearOptions: number[] = [];

  readonly monthNames: string[] = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  readonly weekdayLabels: string[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  async ngOnInit() {
    this.initYearOptions();
    await this.setupDatabase();
    await this.loadDropdowns();
    await this.loadLetterheads();
  }

  private initYearOptions(centerYear: number = new Date().getFullYear()) {
    const startYear = centerYear - 25;
    const endYear = centerYear + 2;
    this.yearOptions = [];
    for (let y = endYear; y >= startYear; y--) {
      this.yearOptions.push(y);
    }
  }

  togglePicker(target: 'entry' | 'view') {
    if (this.activePicker === target) {
      this.activePicker = null;
      return;
    }

    this.activePicker = target;
    const existingValue = target === 'entry' ? this.entryDate : this.viewDate;
    const baseDate = existingValue ? new Date(existingValue + 'T00:00:00') : new Date();

    this.pickerYear = baseDate.getFullYear();
    this.pickerMonth = baseDate.getMonth();
    this.initYearOptions(Math.max(new Date().getFullYear(), this.pickerYear));
    this.buildCalendarGrid();
  }

  closePicker() {
    this.activePicker = null;
  }

  onPickerMonthChange(monthIndex: number | string) {
    this.pickerMonth = Number(monthIndex);
    this.buildCalendarGrid();
  }

  onPickerYearChange(yearValue: number | string) {
    this.pickerYear = Number(yearValue);
    this.buildCalendarGrid();
  }

  stepMonth(delta: number) {
    const moved = new Date(this.pickerYear, this.pickerMonth + delta, 1);
    this.pickerYear = moved.getFullYear();
    this.pickerMonth = moved.getMonth();
    this.buildCalendarGrid();
  }

  selectCalendarDate(isoDate: string) {
    if (this.activePicker === 'entry') {
      this.entryDate = isoDate;
    } else if (this.activePicker === 'view') {
      this.viewDate = isoDate;
    }
    this.activePicker = null;
  }

  jumpToToday() {
    const now = new Date();
    this.pickerYear = now.getFullYear();
    this.pickerMonth = now.getMonth();
    this.buildCalendarGrid();
  }

  private buildCalendarGrid() {
    const firstOfMonth = new Date(this.pickerYear, this.pickerMonth, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(this.pickerYear, this.pickerMonth, 1 - startOffset);

    const cells: CalendarCell[] = [];
    for (let i = 0; i < 42; i++) {
      const current = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const yyyy = current.getFullYear();
      const mm = String(current.getMonth() + 1).padStart(2, '0');
      const dd = String(current.getDate()).padStart(2, '0');

      cells.push({
        isoDate: `${yyyy}-${mm}-${dd}`,
        dayNumber: current.getDate(),
        inMonth: current.getMonth() === this.pickerMonth,
      });
    }

    this.calendarCells = cells;
  }

  async setupDatabase() {
    const db = await Database.load('sqlite:assignments.db');
    await db.execute(`
      CREATE TABLE IF NOT EXISTS attendance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userno TEXT NOT NULL,
        lineno TEXT NOT NULL,
        date TEXT NOT NULL,
        session TEXT NOT NULL DEFAULT 'MORNING' CHECK (session IN ('MORNING', 'EVENING')),
        status TEXT NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'ON LEAVE', 'LATE', 'NO ENTRY')),
        UNIQUE(userno, lineno, date, session)
      );
    `);

    const cols: any[] = await db.select(`PRAGMA table_info(attendance);`);
    const hasSession = cols.some((c) => c.name === 'session');
    if (!hasSession) {
      await db.execute(`
        ALTER TABLE attendance
        ADD COLUMN session TEXT NOT NULL DEFAULT 'MORNING' CHECK (session IN ('MORNING', 'EVENING'));
      `);
    }
    await db.execute(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_user_line_date_session
      ON attendance (userno, lineno, date, session);
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS letterheads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        letterhead_name TEXT NOT NULL,
        tagline TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        website TEXT NOT NULL DEFAULT '',
        ref_prefix TEXT NOT NULL DEFAULT 'REF',
        theme TEXT NOT NULL DEFAULT 'royal-navy',
        signatory_name TEXT NOT NULL DEFAULT '',
        signatory_role TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  async loadLetterheads() {
    try {
      const db = await Database.load('sqlite:assignments.db');
      this.letterheads = await db.select<LetterheadProfile[]>(
        'SELECT * FROM letterheads ORDER BY id DESC'
      );

      if (this.letterheads.length > 0) {
        const first = this.letterheads[0];
        this.selectedLetterheadId = first.id ?? null;
        this.activeLetterhead = first;
      } else {
        this.selectedLetterheadId = null;
        this.activeLetterhead = null;
      }
    } catch (err) {
      console.error('Failed to load letterheads:', err);
    }
  }

  onLetterheadChange(id: number | null) {
    this.selectedLetterheadId = id;
    if (id === null || id === undefined) {
      this.activeLetterhead = null;
      return;
    }
    this.activeLetterhead = this.letterheads.find((lh) => lh.id === Number(id)) ?? null;
  }

  resetdate(flow: string) {
    if (flow === 'entry') {
      this.entryDate = '';
      if (this.activePicker === 'entry') {
        this.activePicker = null;
      }
    }
  }

  async processInputs() {
    if (!this.selecteduserno || !this.selectedlineno || !this.entryDate) {
      await message('Please select User, Line, and Date first.', {
        title: 'Missing Details',
        kind: 'warning',
      });
      return;
    }

    this.activePicker = null;
    this.currscreen = 'entry';
    const db = await Database.load('sqlite:assignments.db');
    const alldates = this.getDateRange(this.entryDate);
    this.attendances = [];

    for (const date of alldates) {
      const dateObj = new Date(date + 'T00:00:00');
      const dayOfWeek = (dateObj.getDay() + 6) % 7;
      const isEnabled = this.selectedlinedays.charAt(dayOfWeek) === 'T';

      if (!isEnabled) continue;

      const rows: any[] = await db.select(
        'SELECT session, status FROM attendance WHERE userno = $1 AND lineno = $2 AND date = $3',
        [this.selecteduserno, this.selectedlineno, date]
      );

      const morningRow = rows.find((r) => r.session === 'MORNING');
      const eveningRow = rows.find((r) => r.session === 'EVENING');

      this.attendances.push({
        userno: this.selecteduserno,
        lineno: this.selectedlineno,
        date,
        day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dayOfWeek],
        enabled: true,
        morning: {
          status: morningRow ? morningRow.status : 'NO ENTRY',
          existingentry: !!morningRow,
        },
        evening: {
          status: eveningRow ? eveningRow.status : 'NO ENTRY',
          existingentry: !!eveningRow,
        },
      });
    }
  }

  async loadDropdowns() {
    try {
      const db = await Database.load('sqlite:assignments.db');
      this.userdrops = await db.select('SELECT username, tag FROM users');
    } catch (error) {
      console.error('Failed to load dropdowns', error);
    }
  }

  async onUserChange() {
    const db = await Database.load('sqlite:assignments.db');
    const selectedUser = this.userdrops.find((user) => user.tag === this.selecteduserno);
    this.linedrops = await db.select(
      'SELECT linename, lineno, days FROM lines WHERE lineno IN (SELECT lineno FROM assignments WHERE userno = $1)',
      [this.selecteduserno]
    );
    if (selectedUser) {
      this.selectedusername = selectedUser.username;
    }
  }

  onLineChange() {
    const selectedLine = this.linedrops.find((line) => line.lineno === this.selectedlineno);
    if (selectedLine) {
      this.selectedlinename = selectedLine.linename;
      this.selectedlinedays = selectedLine.days;
    }
  }

  markAttendance(card: DayAttendanceCard, session: SessionType, status: string) {
    if (session === 'MORNING') {
      card.morning.status = status;
    } else {
      card.evening.status = status;
    }
  }

  async save() {
    let savedCount = 0;
    let errorCount = 0;
    this.isSaving = true;

    try {
      const db = await Database.load('sqlite:assignments.db');

      for (const card of this.attendances) {
        if (!card.enabled) continue;

        const sessionsToSave: { session: SessionType; state: SessionState }[] = [
          { session: 'MORNING', state: card.morning },
          { session: 'EVENING', state: card.evening },
        ];

        for (const item of sessionsToSave) {
          if (item.state.status === 'NO ENTRY' && !item.state.existingentry) {
            continue;
          }

          try {
            if (item.state.existingentry) {
              await this.updateAttendance(db, card.userno, card.lineno, card.date, item.session, item.state.status);
            } else {
              await this.saveAttendance(db, card.userno, card.lineno, card.date, item.session, item.state.status);
              item.state.existingentry = true;
            }
            savedCount++;
          } catch (e) {
            console.error(`Failed to save ${card.date} (${item.session})`, e);
            errorCount++;
          }
        }
      }

      await message(
        `Successfully saved ${savedCount} session records. ${errorCount > 0 ? errorCount + ' failed.' : ''}`,
        {
          title: 'Attendance Sync',
          kind: errorCount > 0 ? 'warning' : 'info',
        }
      );
    } catch (err) {
      console.error('Database connection error', err);
    } finally {
      this.isSaving = false;
    }
  }

  async saveAttendance(
    db: Database,
    userno: string,
    lineno: string,
    date: string,
    session: SessionType,
    status: string
  ): Promise<void> {
    await db.execute(
      'INSERT INTO attendance (userno, lineno, date, session, status) VALUES ($1, $2, $3, $4, $5)',
      [userno, lineno, date, session, status]
    );
  }

  async updateAttendance(
    db: Database,
    userno: string,
    lineno: string,
    date: string,
    session: SessionType,
    status: string
  ): Promise<void> {
    await db.execute(
      'UPDATE attendance SET status = $1 WHERE userno = $2 AND lineno = $3 AND date = $4 AND session = $5',
      [status, userno, lineno, date, session]
    );
  }

  async showData() {
    this.activePicker = null;
    this.currscreen = 'view';
    await this.loadLetterheads();
  }

  getDateRange(inputDate: string): string[] {
    const targetDate = new Date(inputDate + 'T00:00:00');
    const results: string[] = [];
    for (let i = -30; i <= 30; i++) {
      const current = new Date(targetDate);
      current.setDate(targetDate.getDate() + i);
      const yyyy = current.getFullYear();
      const mm = String(current.getMonth() + 1).padStart(2, '0');
      const dd = String(current.getDate()).padStart(2, '0');
      results.push(`${yyyy}-${mm}-${dd}`);
    }
    return results;
  }

  async fetchvalues() {
    if (!this.selecteduserno || !this.selectedlineno || !this.viewDate) {
      await message('Please select User, Line, and Date first.', {
        title: 'Missing Details',
        kind: 'warning',
      });
      return;
    }

    this.activePicker = null;
    const db = await Database.load('sqlite:assignments.db');

    const summaryRows: any[] = await db.select(
      `SELECT status, COUNT(*) AS sessionCount, COUNT(*) * 0.5 AS totalDays
       FROM attendance
       WHERE userno = $1 AND lineno = $2 AND date > $3 AND status != 'NO ENTRY'
       GROUP BY status
       ORDER BY status ASC`,
      [this.selecteduserno, this.selectedlineno, this.viewDate]
    );

    this.existingEntries = summaryRows.map((row) => ({
      status: row.status,
      sessionCount: Number(row.sessionCount),
      totalDays: Number(row.totalDays),
    }));

    const rawRows: { date: string; session: SessionType; status: string }[] = await db.select(
      `SELECT date, session, status
       FROM attendance
       WHERE userno = $1 AND lineno = $2 AND date > $3 AND status != 'NO ENTRY'
       ORDER BY date ASC, session DESC`,
      [this.selecteduserno, this.selectedlineno, this.viewDate]
    );

    this.absentDays = this.buildDayReport(rawRows, 'ABSENT');
    this.presentDays = this.buildDayReport(rawRows, 'PRESENT');
  }

  async exportPdf() {
    if (!this.selecteduserno || !this.selectedlineno || !this.viewDate) {
      await message('Please select User, Line, and Date, then click Fetch before exporting.', {
        title: 'Nothing to Export',
        kind: 'warning',
      });
      return;
    }

    this.activePicker = null;

    if (
      this.existingEntries.length === 0 &&
      this.absentDays.length === 0 &&
      this.presentDays.length === 0
    ) {
      await this.fetchvalues();
    }

    const filePath = await save({
      defaultPath: `attendance-${this.selecteduserno}-${this.viewDate}.html`,
      filters: [{ name: 'HTML Report (Open & Save as PDF)', extensions: ['html'] }],
    });

    if (!filePath) return;

    try {
      const html = this.buildPrintableReportHtml();
      await writeTextFile(filePath, html);
      await message(
        `Report saved to:\n${filePath}\n\nOpen it in your browser and press Ctrl+P / Cmd+P -> Save as PDF.`,
        {
          title: 'Export Complete',
          kind: 'info',
        }
      );
    } catch (err) {
      console.error('Failed to export report:', err);
      await message(`Failed to save report: ${err}`, {
        title: 'Export Error',
        kind: 'error',
      });
    }
  }

  private getLetterheadPalette(theme?: LetterheadTheme) {
    switch (theme) {
      case 'emerald-mint':
        return { primary: '#047857', secondary: '#ecfdf5', border: '#a7f3d0', badgeBg: '#d1fae5', badgeText: '#065f46' };
      case 'terracotta-warm':
        return { primary: '#b45309', secondary: '#fffbeb', border: '#fde68a', badgeBg: '#fef3c7', badgeText: '#92400e' };
      case 'slate-minimal':
        return { primary: '#334155', secondary: '#f8fafc', border: '#cbd5e1', badgeBg: '#e2e8f0', badgeText: '#1e293b' };
      case 'royal-navy':
      default:
        return { primary: '#1e3a8a', secondary: '#eff6ff', border: '#bfdbfe', badgeBg: '#e0e7ff', badgeText: '#3730a3' };
    }
  }

  private buildPrintableReportHtml(): string {
    const lh = this.activeLetterhead;
    const palette = this.getLetterheadPalette(lh?.theme);

    const userDisplay = this.selectedusername
      ? `${this.selectedusername} (${this.selecteduserno})`
      : this.selecteduserno;
    const lineDisplay = this.selectedlinename
      ? `${this.selectedlinename} (${this.selectedlineno})`
      : this.selectedlineno;
    const fromDateDisplay = this.formatForDisplay(this.viewDate);

    const totalPresentDays = this.presentDays.reduce((acc, d) => acc + d.days, 0);
    const totalAbsentDays = this.absentDays.reduce((acc, d) => acc + d.days, 0);

    const vibeHeadline = "Generated On " + new Date().toLocaleDateString() + " " + new Date().toLocaleTimeString();
    const absentWittyNote =
      this.absentDays.length === 0
        ? 'Completely spotless! Either superhuman discipline or the SQLite table is feeling shy.'
        : 'Chronicle of days that mysteriously vanished into thin air.';

    const presentWittyNote =
      this.presentDays.length === 0
        ? 'No present streaks yet — time to summon some morning/evening energy!'
        : 'Proof of life, punctuality, and surviving the shift.';

    const refCode = lh
      ? `${lh.ref_prefix || 'REF'}/${new Date(this.viewDate + 'T00:00:00').getFullYear()}/${this.selecteduserno}`
      : '';

    const summaryRowsHtml =
      this.existingEntries.length > 0
        ? this.existingEntries
            .map(
              (e) =>
                `<tr>
                  <td><span class="status-badge">${this.escapeHtml(e.status)}</span></td>
                  <td class="num">${e.sessionCount}</td>
                  <td class="num strong">${e.totalDays} day${e.totalDays === 1 ? '' : 's'}</td>
                </tr>`
            )
            .join('')
        : `<tr><td colspan="3" class="empty">Nothing logged here yet — even the spreadsheet is waiting.</td></tr>`;

    const absentRowsHtml =
      this.absentDays.length > 0
        ? this.absentDays
            .map(
              (d) =>
                `<tr>
                  <td class="strong">${this.escapeHtml(this.formatForDisplay(d.date))}</td>
                  <td><span class="pill ${d.dayType === 'Full Day' ? 'pill-absent-full' : 'pill-half'}">${this.escapeHtml(d.dayType)}</span></td>
                </tr>`
            )
            .join('')
        : `<tr><td colspan="2" class="empty">Zero absent days! Take a bow.</td></tr>`;

    const presentRowsHtml =
      this.presentDays.length > 0
        ? this.presentDays
            .map(
              (d) =>
                `<tr>
                  <td class="strong">${this.escapeHtml(this.formatForDisplay(d.date))}</td>
                  <td><span class="pill ${d.dayType === 'Full Day' ? 'pill-present-full' : 'pill-half'}">${this.escapeHtml(d.dayType)}</span></td>
                </tr>`
            )
            .join('')
        : `<tr><td colspan="2" class="empty">No present days recorded for this window.</td></tr>`;

    const letterheadHeaderBlock = lh
      ? `
      <div class="lh-banner">
        <div class="lh-org">${this.escapeHtml(lh.letterhead_name)}</div>
        ${lh.tagline ? `<div class="lh-tagline">${this.escapeHtml(lh.tagline)}</div>` : ''}
      </div>
      <div class="lh-contact">
        ${lh.address ? `<span><strong>Address:</strong> ${this.escapeHtml(lh.address)}</span>` : ''}
        ${lh.phone ? `<span><strong>Phone:</strong> ${this.escapeHtml(lh.phone)}</span>` : ''}
        ${lh.email ? `<span><strong>Email:</strong> ${this.escapeHtml(lh.email)}</span>` : ''}
        ${lh.website ? `<span><strong>Web:</strong> ${this.escapeHtml(lh.website)}</span>` : ''}
      </div>
      <div class="lh-submeta">
        <span><strong>Ref:</strong> ${this.escapeHtml(refCode)}</span>
        <span><strong>Generated:</strong> ${this.escapeHtml(this.formatForDisplay(new Date()))}</span>
      </div>`
      : `
      <div class="banner">
        <div>
          <h1>Attendance Report</h1>
          <span class="vibe-tag">${this.escapeHtml(vibeHeadline)}</span>
        </div>
        <div class="rule-note">1 Session = 0.5 Day &bull; 2 Same = Full Day</div>
      </div>`;

    const signatoryBlock = lh && (lh.signatory_name || lh.signatory_role)
      ? `
      <div class="signatory">
        <div class="sig-name">${this.escapeHtml(lh.signatory_name)}</div>
        <div class="sig-role">${this.escapeHtml(lh.signatory_role)}</div>
      </div>`
      : '';

    const footerLeft = 'Powered by Sdreddy and co ' + new Date().getFullYear();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Attendance Report - ${this.escapeHtml(userDisplay)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Roboto, Arial, sans-serif;
      margin: 0;
      padding: 28px;
      background: #f8fafc;
      color: #0f172a;
    }
    .report-shell {
      max-width: 920px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid ${palette.border};
      border-radius: 14px;
      overflow: hidden;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
    }
    .lh-banner {
      background: ${palette.primary};
      color: #ffffff;
      padding: 22px 28px;
    }
    .lh-org {
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .lh-tagline {
      margin-top: 5px;
      font-size: 13px;
      opacity: 0.92;
    }
    .lh-contact {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      padding: 10px 28px;
      background: ${palette.secondary};
      border-bottom: 1px solid ${palette.border};
      font-size: 12px;
      color: #334155;
    }
    .lh-submeta {
      display: flex;
      justify-content: space-between;
      padding: 10px 28px 0;
      font-size: 12px;
      color: #475569;
    }
    .report-body {
      padding: 20px 28px 28px;
    }
    .banner {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 16px;
      border-bottom: 2px solid #e2e8f0;
      margin-bottom: 18px;
    }
    .banner h1 {
      margin: 0 0 4px;
      font-size: 22px;
      letter-spacing: -0.02em;
      color: #0f172a;
    }
    .vibe-tag {
      display: inline-block;
      margin-top: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      background: ${palette.badgeBg};
      color: ${palette.badgeText};
      font-size: 12px;
      font-weight: 600;
    }
    .rule-note {
      font-size: 12px;
      color: #64748b;
      background: #f1f5f9;
      padding: 6px 10px;
      border-radius: 8px;
      white-space: nowrap;
    }
    .report-heading-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin: 8px 0 12px;
    }
    .report-heading-row h1 {
      margin: 0;
      font-size: 18px;
      color: ${palette.primary};
    }
    h2 {
      margin: 18px 0 6px;
      font-size: 15px;
      color: #1e293b;
    }
    .caption {
      margin: 0 0 10px;
      font-size: 12px;
      color: #64748b;
      font-style: italic;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 14px;
      font-size: 13px;
    }
    th, td {
      border: 1px solid #e2e8f0;
      padding: 9px 12px;
      text-align: left;
    }
    th {
      background: ${palette.secondary};
      color: #334155;
      font-weight: 700;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    tbody tr:nth-child(even) {
      background: #fafbfc;
    }
    .strong { font-weight: 600; color: #0f172a; }
    .num { font-variant-numeric: tabular-nums; }
    .empty { text-align: center; color: #64748b; padding: 14px; }
    .status-badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 6px;
      background: #e2e8f0;
      color: #0f172a;
      font-weight: 600;
      font-size: 12px;
    }
    .pill {
      display: inline-block;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
    }
    .pill-present-full {
      background: #dcfce7;
      color: #166534;
    }
    .pill-absent-full {
      background: #fee2e2;
      color: #991b1b;
    }
    .pill-half {
      background: #fef3c7;
      color: #92400e;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
    }
    .signatory {
      margin-top: 28px;
      padding-top: 12px;
    }
    .sig-name {
      font-weight: 700;
      font-size: 14px;
      color: #0f172a;
    }
    .sig-role {
      font-size: 12px;
      color: #64748b;
    }
    .footer-fun {
      padding: 12px 28px;
      border-top: 2px solid ${palette.primary};
      background: ${palette.secondary};
      font-size: 11.5px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .report-shell { box-shadow: none; border: none; max-width: 100%; }
      .grid-2 { grid-template-columns: 1fr 1fr; }
    }
  </style>
</head>
<body>
  <div class="report-shell">
    ${letterheadHeaderBlock}

    <div class="report-body">
      ${
        lh
          ? `<div class="report-heading-row">
               <h1>Attendance Report</h1>
               <span class="vibe-tag">${this.escapeHtml(vibeHeadline)}</span>
             </div>`
          : ''
      }

      <table>
        <thead>
          <tr>
            <th>User Name</th>
            <th>Line Name</th>
            <th>From Date</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="strong">${this.escapeHtml(userDisplay)}</td>
            <td class="strong">${this.escapeHtml(lineDisplay)}</td>
            <td class="strong">${this.escapeHtml(fromDateDisplay)}</td>
          </tr>
        </tbody>
      </table>

      <h2>Session &amp; Day Tally</h2>
      <table>
        <thead>
          <tr>
            <th>Status</th>
            <th>Sessions</th>
            <th>Total Days</th>
          </tr>
        </thead>
        <tbody>${summaryRowsHtml}</tbody>
      </table>

      <div class="grid-2">
        <div>
          <h2>Absent Dates</h2>
          <table>
            <thead>
              <tr><th>Date</th><th>Day Type</th></tr>
            </thead>
            <tbody>${absentRowsHtml}</tbody>
          </table>
        </div>
        <div>
          <h2>Present Dates</h2>
          <table>
            <thead>
              <tr><th>Date</th><th>Day Type</th></tr>
            </thead>
            <tbody>${presentRowsHtml}</tbody>
          </table>
        </div>
      </div>

      ${signatoryBlock}
    </div>

    <div class="footer-fun">
      <span>${footerLeft}</span>
      <span>Present: ${totalPresentDays}d &bull; Absent: ${totalAbsentDays}d</span>
    </div>
  </div>
</body>
</html>`;
  }

  private escapeHtml(value: string): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private buildDayReport(
    rows: { date: string; session: SessionType; status: string }[],
    targetStatus: string
  ): DayReportEntry[] {
    const byDate = new Map<string, { morning?: string; evening?: string }>();

    for (const row of rows) {
      if (row.status === 'NO ENTRY') continue;

      const entry = byDate.get(row.date) ?? {};
      if (row.session === 'MORNING') entry.morning = row.status;
      if (row.session === 'EVENING') entry.evening = row.status;
      byDate.set(row.date, entry);
    }

    const report: DayReportEntry[] = [];

    for (const [date, sessions] of byDate.entries()) {
      const isMorningMatch = sessions.morning === targetStatus;
      const isEveningMatch = sessions.evening === targetStatus;

      if (isMorningMatch && isEveningMatch) {
        report.push({
          date,
          dayType: 'Full Day',
          days: 1,
        });
      } else if (isMorningMatch) {
        report.push({
          date,
          dayType: 'Half Day (Morning)',
          days: 0.5,
        });
      } else if (isEveningMatch) {
        report.push({
          date,
          dayType: 'Half Day (Evening)',
          days: 0.5,
        });
      }
    }

    return report;
  }

  formatForDisplay(date: Date | string): string {
    if (!date) return '';
    if (date instanceof Date) {
      return formatDate(date, 'dd-MMM-yyyy', 'en-US');
    }
    return date.split('-').reverse().join('-');
  }
}