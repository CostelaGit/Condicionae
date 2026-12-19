import PDFDocument from "pdfkit";
import { createWriteStream, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";

export interface PdfOptions {
  title: string;
  code: string;
  revision: string;
  snapshot: any;
}

export async function generatePdf(filePath: string, options: PdfOptions): Promise<void> {
  mkdirSync(dirname(resolve(filePath)), { recursive: true });
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true });
  const stream = createWriteStream(resolve(filePath));
  doc.pipe(stream);

  doc.font("Helvetica-Bold").fontSize(18).text(options.snapshot.maintainer?.trade_name || "PMOC / Relatório", { align: "left" });
  doc.moveDown(0.4);
  const clientLogoPath = options.snapshot.client?.logo_path;
  if (typeof clientLogoPath === "string" && existsSync(clientLogoPath)) {
    doc.image(clientLogoPath, { fit: [110, 70] });
    doc.moveDown(0.4);
  }
  doc.font("Helvetica").fontSize(9).text(`Código: ${options.code || "Não informado"}  |  Revisão: ${options.revision || "Não informada"}`);
  doc.text(`Documento: ${options.title}`);
  doc.moveDown();
  doc.font("Helvetica-Bold").fontSize(16).text(options.title, { align: "center" });
  doc.moveDown();

  doc.font("Helvetica-Bold").fontSize(11).text("Dados do cliente");
  doc.font("Helvetica").fontSize(10);
  doc.text(`Cliente: ${options.snapshot.client?.name || "Não informado"}`);
  doc.text(`CNPJ/Documento: ${options.snapshot.client?.cnpj || "Não informado"}`);
  doc.text(`Instalação: ${options.snapshot.installation?.name || "Não informado"}`);
  doc.text(`Endereço: ${options.snapshot.installation?.address || "Não informado"}`);

  doc.moveDown();
  doc.font("Helvetica-Bold").fontSize(11).text("Dados da mantenedora");
  doc.font("Helvetica").fontSize(10);
  doc.text(`Empresa: ${options.snapshot.maintainer?.trade_name || options.snapshot.maintainer?.legal_name || "Não informado"}`);
  doc.text(`CNPJ: ${options.snapshot.maintainer?.cnpj || "Não informado"}`);
  doc.text(`Responsável técnico: ${options.snapshot.technicalResponsible?.name || "Não informado"}`);

  doc.moveDown();
  if (options.snapshot.equipment) {
    const equipmentList = Array.isArray(options.snapshot.equipment) ? options.snapshot.equipment : [options.snapshot.equipment];
    for (const equipment of equipmentList) {
      doc.addPage();
      doc.font("Helvetica-Bold").fontSize(14).text(`Equipamento ${equipment.tag || ""}`);
      doc.font("Helvetica").fontSize(10);
      doc.text(`Tipo: ${equipment.type_name || "Não informado"}`);
      doc.text(`Ambiente: ${equipment.environment || "Não informado"}`);
      doc.text(`Modelo: ${equipment.model || "Não informado"}  Fabricante: ${equipment.manufacturer || "Não informado"}`);
      doc.text(`Capacidade: ${equipment.capacity || "Não informado"}  Fluido: ${equipment.refrigerant || "Não informado"}`);
      doc.moveDown();

      doc.font("Helvetica-Bold").text("Registro de manutenção");
      doc.font("Helvetica");
      const responses = options.snapshot.responses?.filter((response: any) => response.equipment_id === equipment.id) || [];
      if (responses.length === 0) doc.text("Nenhuma ação registrada.");
      for (const response of responses) {
        const action = JSON.parse(response.action_snapshot);
        const answer = response.answer === "yes" ? "Sim" : response.answer === "no" ? "Não" : response.answer === "na" ? "N/A" : "Não respondido";
        doc.moveDown(0.3);
        doc.font("Helvetica-Bold").text(`${action.category || "Geral"} — ${action.name}`);
        doc.font("Helvetica").text(`Resposta: ${answer}`);
        if (response.measurement) doc.text(`Medição: ${response.measurement} ${action.measurement_unit || ""}`);
        if (response.observation) doc.text(`Observação: ${response.observation}`);
      }
      const attachments = options.snapshot.attachments?.filter((attachment: any) => attachment.equipment_id === equipment.id) || [];
      if (attachments.length > 0) {
        doc.moveDown();
        doc.font("Helvetica-Bold").text("Anexos");
        doc.font("Helvetica");
        for (const attachment of attachments) doc.text(`Foto: ${attachment.file_name}${attachment.caption ? ` — ${attachment.caption}` : ""}`);
      }
    }
  }

  if (options.snapshot.scopes) {
    doc.addPage();
    doc.font("Helvetica-Bold").fontSize(14).text("Escopos e periodicidades");
    doc.font("Helvetica").fontSize(10);
    for (const scope of options.snapshot.scopes) {
      doc.moveDown(0.4);
      doc.font("Helvetica-Bold").text(`${scope.equipment_tag} — ${scope.equipment_type} — ${scope.period_name}`);
      doc.font("Helvetica");
      for (const action of scope.actions) {
        doc.text(`• ${action.category}: ${action.name}${action.requires_measurement ? ` (${action.measurement_unit || "medição"})` : ""}`);
      }
    }
  }

  doc.moveDown(2);
  doc.text("Técnico: __________________________________");
  doc.text("Responsável técnico: ______________________");
  doc.text("Recebimento / cliente: _____________________");

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(i);
    doc.font("Helvetica").fontSize(8);
    doc.text(`Página ${i + 1} de ${range.count}`, 40, 805, { align: "right", width: 515 });
  }

  doc.end();
  await new Promise<void>((resolvePromise, reject) => {
    stream.on("finish", resolvePromise);
    stream.on("error", reject);
  });
}
