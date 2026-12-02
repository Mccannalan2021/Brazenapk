interface Typography {
  fontSize?: string;
  fontFamily?: string;
  fontWeight?: string;
  fontStyle?: string;
}

export interface Theme {
  name: string;
  colors: {
    background: string;
    foreground: string;
    card: string;
    cardForeground: string;
    popover: string;
    popoverForeground: string;
    primary: string;
    primaryForeground: string;
    secondary: string;
    secondaryForeground: string;
    tertiary: string;
    tertiaryForeground: string;
    muted: string;
    mutedForeground: string;
    accent: string;
    accentForeground: string;
    destructive: string;
    destructiveForeground: string;
    success: string;
    successForeground: string;
    /** Daily reminders: open task box (strong red, white text) and done box (green, white text). */
    taskOpen: string;
    taskOpenForeground: string;
    taskDone: string;
    taskDoneForeground: string;
    /** Baby names: the pink (girl) and blue (boy) ribbons, with readable text on each. */
    ribbonGirl: string;
    ribbonGirlForeground: string;
    ribbonBoy: string;
    ribbonBoyForeground: string;
    warning: string;
    warningForeground: string;
    border: string;
    input: string;
    ring: string;
    overlay: string;
    notification: string;
    /** Categorical colors for genre tiles, mix stripes and the listening charts. */
    /** High-contrast text on the four colored answer tiles. */
    answerForeground: string;
    chart1: string;
    chart2: string;
    chart3: string;
    chart4: string;
    chart5: string;
    chart6: string;
    /** Grid lines and axis labels for the listening charts. */
    chartGrid: string;
    chartAxis: string;
  };
  typography: {
    h1?: Typography;
    h2?: Typography;
    h3?: Typography;
    h4?: Typography;
    h5?: Typography;
    h6?: Typography;
    body?: Typography;
    caption?: Typography;
    button?: Typography;
  };
}
