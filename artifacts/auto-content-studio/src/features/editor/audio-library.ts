export type RemoteAudioAsset = {
  id: string;
  label: string;
  url: string;
  sourceLabel: string;
  sourceUrl: string;
  licenseLabel: string;
  licenseUrl: string;
};

export const MUSIC_TRACKS: RemoteAudioAsset[] = [
  {
    id: "inspiring",
    label: "Inspiring · Business",
    url: "https://archive.org/download/jamendo-357128/01-1728084-howserg-Inspiring%20Piano.mp3",
    sourceLabel: "Howserg · Inspiring Piano",
    sourceUrl: "https://archive.org/details/jamendo-357128",
    licenseLabel: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
  },
  {
    id: "afrobeat",
    label: "Afrobeat · Creator",
    url: "https://archive.org/download/venus-afrobeat/08%20-%20Venus%20Afrobeat.mp3",
    sourceLabel: "Viejuno Vanguard · Venus Afrobeat",
    sourceUrl: "https://archive.org/details/venus-afrobeat",
    licenseLabel: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    id: "calm",
    label: "Calm · Documentary / Church",
    url: "https://archive.org/download/jamendo-402072/01-1490094-Nerevarin-Relaxing%20Inspiring%20Corporative%20Uplifting%20Piano.mp3",
    sourceLabel: "Nerevarin · Relaxing Inspiring Piano",
    sourceUrl: "https://archive.org/details/jamendo-402072",
    licenseLabel: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
  },
];

export const SOUND_EFFECTS: RemoteAudioAsset[] = [
  {
    id: "whoosh",
    label: "Whoosh at hook",
    url: "https://archive.org/download/best-whoosh-sound-effects/best%20whoosh%20sound%20effects.mp3",
    sourceLabel: "Taculia · Best Whoosh Sound Effects",
    sourceUrl: "https://archive.org/details/best-whoosh-sound-effects",
    licenseLabel: "Public Domain Mark",
    licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
  },
  {
    id: "pop",
    label: "Pop at CTA",
    url: "https://cdn.freesound.org/previews/401/401542_2331641-hq.mp3",
    sourceLabel: "ConarB13 · Pop Sound",
    sourceUrl: "https://freesound.org/people/ConarB13/sounds/401542/",
    licenseLabel: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  {
    id: "cash",
    label: "Cash at sale outro",
    url: "https://archive.org/download/CoinsFallingOutOfAVendingMachine/STE-006.mp3",
    sourceLabel: "Coins falling out of a vending machine",
    sourceUrl: "https://archive.org/details/CoinsFallingOutOfAVendingMachine",
    licenseLabel: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  {
    id: "bell",
    label: "Bell / notification",
    url: "https://archive.org/download/notification-18-270129/notification-18-270129.mp3",
    sourceLabel: "Notification 18",
    sourceUrl: "https://archive.org/details/notification-18-270129",
    licenseLabel: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  {
    id: "click",
    label: "Click",
    url: "https://archive.org/download/mouse-click-sound/mouse-click-sound.mp3",
    sourceLabel: "Mouse click sound",
    sourceUrl: "https://archive.org/details/mouse-click-sound",
    licenseLabel: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
];
