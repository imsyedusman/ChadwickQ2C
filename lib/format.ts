const zone = 'Australia/Sydney';

export const formatNumber = new Intl.NumberFormat('en-AU').format;
export const formatMoney = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format;
export const formatDateTime = (value: string | Date) =>
  new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone })
    .format(new Date(value));
export const plural = (count: number, word: string) => `${formatNumber(count)} ${word}${count === 1 ? '' : 's'}`;
