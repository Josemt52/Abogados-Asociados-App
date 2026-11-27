/** Page numbers are one-based. Keep the chosen order and include each page once. */
export function parsePageRange(input: string, total: number): number[] {
    const pages = new Set<number>();
    for (const part of input.split(',')) {
        const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part.trim());
        if (!match) throw new Error('Indica páginas o rangos, por ejemplo 1, 3-5.');
        const first = Number(match[1]);
        const last = Number(match[2] ?? match[1]);
        if (first < 1 || last > total || last < first) {
            throw new Error(`Selecciona páginas del 1 al ${total} y escribe los rangos de menor a mayor.`);
        }
        for (let page = first; page <= last; page++) pages.add(page);
    }
    return [...pages];
}
