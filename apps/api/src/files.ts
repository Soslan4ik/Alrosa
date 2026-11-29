import { BadRequestException, Controller, Get, Param, Req, Res } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { Database, audit } from './db';
import { AuthRequest } from './auth';
import { Id, parse } from './inputs';
import { CalculationsService } from './calculations';
import { buildReport, csvTable, reportTables } from './reports';

@Controller()
export class FilesController {
  constructor(
    private readonly calculations: CalculationsService,
    private readonly db: Database,
  ) {}
  @Get('calculations/:id/export/:format')
  async export(
    @Param('id') id: string,
    @Param('format') format: string,
    @Req() req: AuthRequest,
    @Res() res: Response,
  ) {
    if (!['json', 'csv', 'xlsx'].includes(format))
      throw new BadRequestException('Формат: JSON, CSV или XLSX.');
    const calculation = await this.calculations.get(parse(Id, id));
    const report = buildReport(calculation);
    const tables = reportTables(report);
    await this.db.atomic((tx) => audit(tx, req.actor.id, 'EXPORT', id, { format }));
    const baseName = `costing-${report.Паспорт['Расчётный период']}-v${calculation.version}`;
    if (format === 'json') {
      res
        .type('application/json')
        .attachment(`${baseName}.json`)
        .send(JSON.stringify(report, null, 2));
      return;
    }
    if (format === 'csv') {
      const table = tables[0]!;
      res
        .type('text/csv; charset=utf-8')
        .attachment(`${baseName}.csv`)
        .send(csvTable(table.headers, table.rows));
      return;
    }
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Alrosa';
    const meta = workbook.addWorksheet('Паспорт');
    meta.addRows([['Калькуляция себестоимости'], ...Object.entries(report.Паспорт)]);
    const totals = workbook.addWorksheet('Итоги');
    totals.addRows([['Показатель', 'Значение'], ...Object.entries(report.Итоги)]);
    for (const table of tables) {
      const sheet = workbook.addWorksheet(table.title);
      sheet.addRows([table.headers, ...table.rows]);
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: sheet.rowCount, column: table.headers.length },
      };
    }
    for (const sheet of workbook.worksheets) {
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      sheet.getRow(1).font = { bold: true };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF0E4' } };
      sheet.getRow(1).height = 44;
      sheet.columns.forEach((column) => {
        let width = 16;
        column.eachCell?.({ includeEmpty: true }, (cell) => {
          width = Math.max(
            width,
            ...String(cell.value ?? '')
              .split('\n')
              .map((line) => line.length + 2),
          );
          cell.alignment = { vertical: 'top', wrapText: true };
        });
        column.width = Math.min(width, 48);
        column.numFmt = '@';
      });
    }
    res
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .attachment(`${baseName}.xlsx`)
      .send(Buffer.from(await workbook.xlsx.writeBuffer()));
  }
}
