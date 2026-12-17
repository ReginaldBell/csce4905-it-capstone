from math import isfinite


AREA_LIMIT = 120
DESCRIPTION_LIMIT = 1000


def coordinates(form):
    try:
        latitude = float(form.get("latitude", ""))
        longitude = float(form.get("longitude", ""))
    except (TypeError, ValueError):
        raise ValueError("Choose a location on the map or use your current location.")
    if not (isfinite(latitude) and isfinite(longitude)):
        raise ValueError("Choose a valid location.")
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise ValueError("Choose a valid location.")
    return latitude, longitude
