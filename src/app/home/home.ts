import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

type TrainKind = 'WAP7' | 'VANDE_BHARAT' | 'AMRIT_BHARAT';
type TrackLane = 'UP' | 'DN';

interface RailwayStation {
  code: string;
  name: string;
  x: number; // % across corridor
  highlighted: boolean;
}

interface BlockSignal {
  id: number;
  x: number;
  aspect: 'PROCEED' | 'CAUTION';
}

interface ControlledTrain {
  id: number;
  kind: TrainKind;
  locoOrType: string;
  x: number;
  speed: number; // % per second
  direction: 1 | -1;
  lane: TrackLane;
  nextStation: string;
  themeColor: string;
  held: boolean;
}

@Component({
  selector: 'app-home',
  imports: [CommonModule, RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements OnInit, OnDestroy {
  stations: RailwayStation[] = [];
  signals: BlockSignal[] = [];
  trains: ControlledTrain[] = [];
  activeControlMessage = 'LINE CLEAR · ALL BLOCKS';

  private frameId: number | null = null;
  private lastTime = 0;
  private controlTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.initCorridor();
    this.lastTime = performance.now();
    this.tick(this.lastTime);
    this.startSectionControlLoop();
  }

  ngOnDestroy(): void {
    if (this.frameId !== null) {
      cancelAnimationFrame(this.frameId);
    }
    if (this.controlTimer) {
      clearInterval(this.controlTimer);
    }
  }

  private initCorridor(): void {
    this.stations = [
      { code: 'BZA', name: 'Vijayawada', x: 8, highlighted: false },
      { code: 'RJY', name: 'Rajahmundry', x: 31, highlighted: false },
      { code: 'APT', name: 'Anaparthi', x: 54, highlighted: false },
      { code: 'SLO', name: 'Samarlakota', x: 77, highlighted: false },
      { code: 'VSKP', name: 'Visakhapatnam', x: 94, highlighted: false },
    ];

    this.signals = [
      { id: 1, x: 19, aspect: 'PROCEED' },
      { id: 2, x: 42, aspect: 'PROCEED' },
      { id: 3, x: 65, aspect: 'PROCEED' },
      { id: 4, x: 85, aspect: 'PROCEED' },
    ];

    this.trains = [
      {
        id: 1,
        kind: 'VANDE_BHARAT',
        locoOrType: 'VANDE BHARAT',
        x: 12,
        speed: 9.5,
        direction: 1,
        lane: 'UP',
        nextStation: 'KZJ',
        themeColor: '#0284c7',
        held: false,
      },
      {
        id: 2,
        kind: 'WAP7',
        locoOrType: 'WAP-7',
        x: 48,
        speed: 7.2,
        direction: 1,
        lane: 'UP',
        nextStation: 'BPQ',
        themeColor: '#2563eb',
        held: false,
      },
      {
        id: 3,
        kind: 'AMRIT_BHARAT',
        locoOrType: 'AMRIT BHARAT',
        x: 84,
        speed: 8.1,
        direction: -1,
        lane: 'DN',
        nextStation: 'BPQ',
        themeColor: '#ea580c',
        held: false,
      },
    ];
  }

  private tick = (now: number): void => {
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    for (const train of this.trains) {
      if (train.held) continue;

      train.x += train.direction * train.speed * dt;
      train.nextStation = this.computeNextStation(train.x, train.direction);

      if (train.direction === 1 && train.x > 106) {
        train.x = -14;
        this.highlightStation(0);
      } else if (train.direction === -1 && train.x < -14) {
        train.x = 106;
        this.highlightStation(this.stations.length - 1);
      }
    }

    this.frameId = requestAnimationFrame(this.tick);
  };

  private computeNextStation(x: number, direction: 1 | -1): string {
    if (direction === 1) {
      const ahead = this.stations.find((s) => s.x >= x);
      return ahead ? ahead.code : this.stations[this.stations.length - 1].code;
    } else {
      const reversed = [...this.stations].reverse();
      const ahead = reversed.find((s) => s.x <= x);
      return ahead ? ahead.code : this.stations[0].code;
    }
  }

  private highlightStation(index: number): void {
    const stn = this.stations[index];
    if (!stn) return;
    stn.highlighted = true;
    setTimeout(() => {
      stn.highlighted = false;
    }, 1200);
  }

  private startSectionControlLoop(): void {
    this.controlTimer = setInterval(() => {
      const randomTrain = this.trains[Math.floor(Math.random() * this.trains.length)];
      const randomSignal = this.signals[Math.floor(Math.random() * this.signals.length)];

      if (randomSignal) {
        randomSignal.aspect = Math.random() > 0.35 ? 'PROCEED' : 'CAUTION';
      }

      if (randomTrain) {
        const shouldHold = Math.random() < 0.35;
        randomTrain.held = shouldHold;

        const targetStn = this.stations.find((s) => s.code === randomTrain.nextStation);
        if (targetStn) {
          targetStn.highlighted = true;
          setTimeout(() => (targetStn.highlighted = false), 1400);
        }

        this.activeControlMessage = shouldHold
          ? `HOLD ${randomTrain.locoOrType} AT SIGNAL → ${randomTrain.nextStation}`
          : `CLEAR ${randomTrain.locoOrType} TOWARD ${randomTrain.nextStation}`;
      }
    }, 3400);
  }
}