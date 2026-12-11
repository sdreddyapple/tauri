import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Database from '@tauri-apps/plugin-sql';
import { message, save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';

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

@Component({
  selector: 'app-letterhead',
  imports: [FormsModule, CommonModule],
  templateUrl: './letter-head.html',
  styleUrl: './letter-head.css',
})
export class Letterhead implements OnInit {
  profiles: LetterheadProfile[] = [];
  selectedProfileId: number | null = null;
  isSaving: boolean = false;

  // Selectable letter date & sample memo fields for live preview / export
  sampleDate: string = new Date().toISOString().slice(0, 10);
  sampleRefNo: string = '001';
  sampleSubject: string = 'Attendance & Assignment Confirmation';
  sampleBody: string =
    'This letter confirms the assignment and attendance records for the selected period in accordance with our operational guidelines.';

  form: LetterheadProfile = this.createEmptyForm();

  readonly themes: { id: LetterheadTheme; label: string; accent: string }[] = [
    { id: 'royal-navy', label: 'Royal Navy', accent: '#1e3a8a' },
    { id: 'emerald-mint', label: 'Emerald Mint', accent: '#047857' },
    { id: 'terracotta-warm', label: 'Terracotta Warm', accent: '#b45309' },
    { id: 'slate-minimal', label: 'Slate Minimal', accent: '#334155' },
  ];

  private createEmptyForm(): LetterheadProfile {
    return {
      letterhead_name: 'Apex Operations & Line Management',
      tagline: 'Precision Scheduling • Transparent Records',
      address: 'Plot 42, Industrial Tech Park, Hyderabad, Telangana 500049',
      phone: '+91 40 2300 4567',
      email: 'admin@apexops.example',
      website: 'www.apexops.example',
      ref_prefix: 'APEX/LH',
      theme: 'royal-navy',
      signatory_name: 'Authorized Signatory',
      signatory_role: 'Operations Lead',
    };
  }

  async ngOnInit() {
    await this.setupDatabase();
    await this.loadProfiles();
  }

  async setupDatabase() {
    const db = await Database.load('sqlite:assignments.db');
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

  async loadProfiles() {
    try {
      const db = await Database.load('sqlite:assignments.db');
      this.profiles = await db.select<LetterheadProfile[]>(
        'SELECT * FROM letterheads ORDER BY id DESC'
      );

      if (this.profiles.length > 0 && this.selectedProfileId === null) {
        this.selectProfile(this.profiles[0]);
      }
    } catch (err) {
      console.error('Failed to load letterhead profiles:', err);
    }
  }

  onProfileSelectById(id: number | null) {
    if (id === null || id === undefined) return;
    const found = this.profiles.find((p) => p.id === Number(id));
    if (found) {
      this.selectProfile(found);
    }
  }

  selectProfile(profile: LetterheadProfile) {
    this.selectedProfileId = profile.id ?? null;
    this.form = { ...profile };
  }

  startNew() {
    this.selectedProfileId = null;
    this.form = this.createEmptyForm();
    this.form.letterhead_name = '';
  }

  async saveProfile() {
    const trimmedName = this.form.letterhead_name.trim();
    if (!trimmedName) {
      await message('Please enter a Letterhead Name before saving.', {
        title: 'Validation Required',
        kind: 'warning',
      });
      return;
    }

    this.isSaving = true;
    try {
      const db = await Database.load('sqlite:assignments.db');

      if (this.selectedProfileId !== null) {
        await db.execute(
          `UPDATE letterheads
           SET letterhead_name = $1,
               tagline = $2,
               address = $3,
               phone = $4,
               email = $5,
               website = $6,
               ref_prefix = $7,
               theme = $8,
               signatory_name = $9,
               signatory_role = $10,
               updated_at = datetime('now')
           WHERE id = $11`,
          [
            trimmedName,
            this.form.tagline.trim(),
            this.form.address.trim(),
            this.form.phone.trim(),
            this.form.email.trim(),
            this.form.website.trim(),
            this.form.ref_prefix.trim() || 'REF',
            this.form.theme,
            this.form.signatory_name.trim(),
            this.form.signatory_role.trim(),
            this.selectedProfileId,
          ]
        );
      } else {
        await db.execute(
          `INSERT INTO letterheads (
             letterhead_name, tagline, address, phone, email, website,
             ref_prefix, theme, signatory_name, signatory_role
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            trimmedName,
            this.form.tagline.trim(),
            this.form.address.trim(),
            this.form.phone.trim(),
            this.form.email.trim(),
            this.form.website.trim(),
            this.form.ref_prefix.trim() || 'REF',
            this.form.theme,
            this.form.signatory_name.trim(),
            this.form.signatory_role.trim(),
          ]
        );
      }

      await this.loadProfiles();
      const latest = this.profiles.find((p) =>
        this.selectedProfileId !== null ? p.id === this.selectedProfileId : p.letterhead_name === trimmedName
      );
      if (latest?.id) {
        this.selectedProfileId = latest.id;
      }

      await message('Letterhead details saved to database.', {
        title: 'Saved',
        kind: 'info',
      });
    } catch (err) {
      console.error('Failed to save letterhead:', err);
      await message(`Could not save letterhead: ${err}`, {
        title: 'Save Error',
        kind: 'error',
      });
    } finally {
      this.isSaving = false;
    }
  }

  async deleteSelected() {
    if (this.selectedProfileId === null) return;

    try {
      const db = await Database.load('sqlite:assignments.db');
      await db.execute('DELETE FROM letterheads WHERE id = $1', [this.selectedProfileId]);
      this.selectedProfileId = null;
      await this.loadProfiles();
      this.form = this.createEmptyForm();

      await message('Letterhead deleted.', {
        title: 'Deleted',
        kind: 'info',
      });
    } catch (err) {
      console.error('Failed to delete letterhead:', err);
      await message(`Could not delete letterhead: ${err}`, {
        title: 'Delete Error',
        kind: 'error',
      });
    }
  }

  get formattedRef(): string {
    const prefix = (this.form.ref_prefix || 'REF').trim();
    const num = (this.sampleRefNo || '001').trim();
    const year = this.sampleDate ? new Date(this.sampleDate + 'T00:00:00').getFullYear() : new Date().getFullYear();
    return `${prefix}/${year}/${num}`;
  }

  get formattedLetterDate(): string {
    if (!this.sampleDate) return '';
    const parts = this.sampleDate.split('-');
    if (parts.length !== 3) return this.sampleDate;
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }

  async exportLetterheadHtml() {
    if (!this.form.letterhead_name.trim()) {
      await message('Enter a Letterhead Name first.', {
        title: 'Nothing to Export',
        kind: 'warning',
      });
      return;
    }

    const safeSlug = this.form.letterhead_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const filePath = await save({
      defaultPath: `letterhead-${safeSlug || 'template'}.html`,
      filters: [{ name: 'HTML Letterhead (Open & Save as PDF)', extensions: ['html'] }],
    });

    if (!filePath) return;

    try {
      await writeTextFile(filePath, this.buildStandaloneHtml());
      await message(
        `Letterhead saved to:\n${filePath}\n\nOpen in your browser and press Ctrl+P / Cmd+P -> Save as PDF.`,
        {
          title: 'Export Complete',
          kind: 'info',
        }
      );
    } catch (err) {
      console.error('Failed to export letterhead:', err);
      await message(`Export failed: ${err}`, {
        title: 'Export Error',
        kind: 'error',
      });
    }
  }

  private getThemePalette() {
    switch (this.form.theme) {
      case 'emerald-mint':
        return { primary: '#047857', secondary: '#ecfdf5', border: '#a7f3d0', textOnPrimary: '#ffffff' };
      case 'terracotta-warm':
        return { primary: '#b45309', secondary: '#fffbeb', border: '#fde68a', textOnPrimary: '#ffffff' };
      case 'slate-minimal':
        return { primary: '#334155', secondary: '#f8fafc', border: '#cbd5e1', textOnPrimary: '#ffffff' };
      case 'royal-navy':
      default:
        return { primary: '#1e3a8a', secondary: '#eff6ff', border: '#bfdbfe', textOnPrimary: '#ffffff' };
    }
  }

  private buildStandaloneHtml(): string {
    const palette = this.getThemePalette();
    const esc = (v: string) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(this.form.letterhead_name)} - Letterhead</title>
  <style>
    body { margin: 0; padding: 28px; background: #f1f5f9; font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; }
    .sheet { max-width: 800px; margin: 0 auto; background: #fff; border: 1px solid ${palette.border}; border-radius: 10px; overflow: hidden; }
    .lh-header { background: ${palette.primary}; color: ${palette.textOnPrimary}; padding: 24px 28px; }
    .lh-title { margin: 0; font-size: 24px; letter-spacing: 0.02em; }
    .lh-tagline { margin: 6px 0 0; opacity: 0.9; font-size: 13px; }
    .lh-contact-bar { background: ${palette.secondary}; border-bottom: 1px solid ${palette.border}; padding: 10px 28px; font-size: 12px; color: #334155; display: flex; flex-wrap: wrap; gap: 16px; }
    .lh-body { padding: 28px; }
    .meta-row { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 20px; color: #475569; }
    .subject { font-weight: 700; font-size: 15px; margin-bottom: 14px; color: ${palette.primary}; }
    .content { font-size: 14px; line-height: 1.65; white-space: pre-line; margin-bottom: 36px; }
    .sign-block { margin-top: 24px; font-size: 13px; }
    .sign-name { font-weight: 700; color: #0f172a; }
    .sign-role { color: #64748b; }
    .lh-footer { border-top: 2px solid ${palette.primary}; padding: 12px 28px; font-size: 11.5px; color: #64748b; background: ${palette.secondary}; }
    @media print { body { background: #fff; padding: 0; } .sheet { border: none; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="lh-header">
      <h1 class="lh-title">${esc(this.form.letterhead_name)}</h1>
      ${this.form.tagline ? `<p class="lh-tagline">${esc(this.form.tagline)}</p>` : ''}
    </div>
    <div class="lh-contact-bar">
      ${this.form.address ? `<span><strong>Address:</strong> ${esc(this.form.address)}</span>` : ''}
      ${this.form.phone ? `<span><strong>Phone:</strong> ${esc(this.form.phone)}</span>` : ''}
      ${this.form.email ? `<span><strong>Email:</strong> ${esc(this.form.email)}</span>` : ''}
      ${this.form.website ? `<span><strong>Web:</strong> ${esc(this.form.website)}</span>` : ''}
    </div>
    <div class="lh-body">
      <div class="meta-row">
        <span><strong>Ref:</strong> ${esc(this.formattedRef)}</span>
        <span><strong>Date:</strong> ${esc(this.formattedLetterDate)}</span>
      </div>
      <div class="subject">Subject: ${esc(this.sampleSubject)}</div>
      <div class="content">${esc(this.sampleBody)}</div>
      <div class="sign-block">
        <div class="sign-name">${esc(this.form.signatory_name)}</div>
        <div class="sign-role">${esc(this.form.signatory_role)}</div>
      </div>
    </div>
    <div class="lh-footer">${esc(this.form.letterhead_name)} &bull; ${esc(this.form.address)}</div>
  </div>
</body>
</html>`;
  }
}