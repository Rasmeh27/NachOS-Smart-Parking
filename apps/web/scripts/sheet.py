"""Hoja de contacto: python scripts/sheet.py salida.png alto archivo1 archivo2 ... (una fila)."""
import sys
from PIL import Image
out, height, *files = sys.argv[1:]
height = int(height)
images = [Image.open(f).convert('RGB') for f in files]
images = [i.resize((round(i.width * height / i.height), height)) for i in images]
sheet = Image.new('RGB', (sum(i.width for i in images) + 12 * (len(images) - 1), height), 'white')
x = 0
for i in images:
    sheet.paste(i, (x, 0)); x += i.width + 12
sheet.save(out)
