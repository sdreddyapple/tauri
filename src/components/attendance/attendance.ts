import { Component, OnInit } from '@angular/core';
import { CommonModule, formatDate } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Database from '@tauri-apps/plugin-sql';
import { message } from '@tauri-apps/plugin-dialog';

export type SessionType = 'MORNING' | 'EVENING';

export interface SessionState {
  status: string;
  existingentry: boolean;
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
  existingEntries: any[] = [];
  absentDays: any[] = [];
  presentDays: any[] = [];

  async ngOnInit() {
    await this.setupDatabase();
    await this.loadDropdowns();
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
  }

  resetdate(flow: string) {
    if (flow === 'entry') {
      this.entryDate = '';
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

  showData() {
    this.currscreen = 'view';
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
    const db = await Database.load('sqlite:assignments.db');

    this.existingEntries = await db.select(
      `SELECT session, status, COUNT(*) AS total
       FROM attendance
       WHERE userno = $1 AND lineno = $2 AND date > $3
       GROUP BY session, status
       ORDER BY session DESC, status ASC`,
      [this.selecteduserno, this.selectedlineno, this.viewDate]
    );

    this.absentDays = await db.select(
      `SELECT date, session
       FROM attendance
       WHERE userno = $1 AND lineno = $2 AND date > $3 AND status = 'ABSENT'
       ORDER BY date ASC, session DESC`,
      [this.selecteduserno, this.selectedlineno, this.viewDate]
    );

    this.presentDays = await db.select(
      `SELECT date, session
       FROM attendance
       WHERE userno = $1 AND lineno = $2 AND date > $3 AND status = 'PRESENT'
       ORDER BY date ASC, session DESC`,
      [this.selecteduserno, this.selectedlineno, this.viewDate]
    );
  }

  formatForDisplay(date: Date | string): string {
    if (!date) return '';
    if (date instanceof Date) {
      return formatDate(date, 'dd-MMM-yyyy', 'en-US');
    }
    return date.split('-').reverse().join('-');
  }
}