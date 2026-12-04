"""Build a tiny two-sheet OOXML workbook in memory for the browser import test."""
import io
import sys
import zipfile

buffer = io.BytesIO()
with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("xl/workbook.xml", '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="模板" r:id="r1"/><sheet name="已结案" r:id="r2"/></sheets></workbook>')
    z.writestr("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="r1" Type="urn:test/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="urn:test/worksheet" Target="worksheets/sheet2.xml"/></Relationships>')
    z.writestr("xl/sharedStrings.xml", "<sst><si><t>账户名</t></si></sst>")
    def row(n, data):
        return '<row r="%d">' % n + ''.join('<c r="%s%d" t="inlineStr"><is><t>%s</t></is></c>' % (chr(65+i),n,x) for i,x in enumerate(data)) + '</row>'
    for i, name in enumerate(["甲表","乙表"],1):
        head=row(1,["账户名","平台","合作价格","合作状态","播放量","点赞数","收藏数","转发数"]).replace('<c r="A1" t="inlineStr"><is><t>账户名</t></is></c>','<c r="A1" t="s"><v>0</v></c>')
        body=row(3,[name,"IG",100,"已结案",1000,50,20,10])
        z.writestr("xl/worksheets/sheet%d.xml"%i,'<worksheet><sheetData>'+head+body+'</sheetData></worksheet>')
sys.stdout.buffer.write(buffer.getvalue())
