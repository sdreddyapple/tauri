import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LetterHead } from './letter-head';

describe('LetterHead', () => {
  let component: LetterHead;
  let fixture: ComponentFixture<LetterHead>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LetterHead]
    })
    .compileComponents();

    fixture = TestBed.createComponent(LetterHead);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
