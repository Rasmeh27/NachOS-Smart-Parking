"""Lists the webcams without turning them on.

It asks Windows (DirectShow, through COM) for the names of the video devices, in the same order
that OpenCV uses for its DirectShow indexes. Reading a name does not activate the camera; only
`probe` opens the devices, and the API does it just when it is requested explicitly.
"""

import ctypes
import logging
import sys
import uuid
from collections.abc import Callable
from dataclasses import dataclass

import cv2

logger = logging.getLogger(__name__)
MAX_DEVICES = 16


@dataclass(frozen=True)
class CameraDevice:
    index: int
    name: str
    backend: str


def _guid(text: str) -> ctypes.Array:
    return (ctypes.c_byte * 16).from_buffer_copy(uuid.UUID(text).bytes_le)


_DEVICE_ENUM = _guid("62BE5D10-60EB-11D0-BD3B-00A0C911CE86")
_CREATE_DEV_ENUM = _guid("29840822-5B84-11D0-BD3B-00A0C911CE86")
_VIDEO_INPUT = _guid("860BB310-5D01-11D0-BD3B-00A0C911CE86")
_PROPERTY_BAG = _guid("55272A00-42CB-11CE-8135-00AA004BB851")
_VT_BSTR = 8


class _Variant(ctypes.Structure):
    _fields_ = [
        ("kind", ctypes.c_ushort),
        ("reserved", ctypes.c_ushort * 3),
        ("value", ctypes.c_void_p),
        ("extra", ctypes.c_void_p),
    ]


def _call(pointer: ctypes.c_void_p, slot: int, *arguments: object) -> int:
    """Calls a COM method by its position in the interface table."""
    table = ctypes.cast(pointer, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    prototype = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, *[type(a) for a in arguments])
    return prototype(table[slot])(pointer, *arguments)


def _release(pointer: ctypes.c_void_p) -> None:
    if pointer:
        _call(pointer, 2)


def _friendly_name(moniker: ctypes.c_void_p) -> str | None:
    bag = ctypes.c_void_p()
    # IMoniker::BindToStorage only reads the registry; BindToObject would open the device.
    bound = _call(
        moniker,
        9,
        ctypes.c_void_p(),
        ctypes.c_void_p(),
        ctypes.cast(_PROPERTY_BAG, ctypes.c_void_p),
        ctypes.cast(ctypes.byref(bag), ctypes.c_void_p),
    )
    if bound != 0:
        return None
    value = _Variant()
    try:
        status = _call(
            bag,
            3,
            ctypes.c_wchar_p("FriendlyName"),
            ctypes.cast(ctypes.byref(value), ctypes.c_void_p),
            ctypes.c_void_p(),
        )
        if status != 0 or value.kind != _VT_BSTR or not value.value:
            return None
        return ctypes.wstring_at(value.value)
    finally:
        ctypes.windll.oleaut32.VariantClear(ctypes.byref(value))
        _release(bag)


def _directshow_names() -> list[str]:
    ole32 = ctypes.windll.ole32
    initialised = ole32.CoInitializeEx(None, 0) >= 0
    creator, monikers = ctypes.c_void_p(), ctypes.c_void_p()
    names: list[str] = []
    try:
        if ole32.CoCreateInstance(_DEVICE_ENUM, None, 1, _CREATE_DEV_ENUM, ctypes.byref(creator)):
            return names
        status = _call(
            creator,
            3,
            ctypes.cast(_VIDEO_INPUT, ctypes.c_void_p),
            ctypes.cast(ctypes.byref(monikers), ctypes.c_void_p),
            ctypes.c_ulong(0),
        )
        if status != 0:  # S_FALSE: there are no cameras
            return names
        while len(names) < MAX_DEVICES:
            moniker = ctypes.c_void_p()
            status = _call(
                monikers,
                3,
                ctypes.c_ulong(1),
                ctypes.cast(ctypes.byref(moniker), ctypes.c_void_p),
                ctypes.c_void_p(),
            )
            if status != 0:
                break
            names.append(_friendly_name(moniker) or f"Cámara {len(names)}")
            _release(moniker)
        return names
    finally:
        _release(monikers)
        _release(creator)
        if initialised:
            ole32.CoUninitialize()


def _opens(index: int) -> bool:
    capture = cv2.VideoCapture(index, cv2.CAP_DSHOW)
    try:
        return capture.isOpened() and capture.read()[0]
    finally:
        capture.release()


def list_cameras(
    *,
    probe: bool = False,
    busy: int | None = None,
    names: Callable[[], list[str]] | None = None,
    opens: Callable[[int], bool] = _opens,
) -> list[CameraDevice]:
    """`busy` is the camera already in use: probing it would interrupt the capture."""
    if names is None:
        if sys.platform != "win32":
            return []
        names = _directshow_names
    try:
        found = [CameraDevice(index, name, "dshow") for index, name in enumerate(names())]
    except OSError as error:
        logger.warning("No se pudieron enumerar las cámaras: %s", error)
        return []
    if not probe:
        return found
    return [device for device in found if device.index == busy or opens(device.index)]
