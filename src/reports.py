from datetime import datetime, timedelta
from uuid import uuid4

from flask import (
    Blueprint,
    abort,
    current_app,
    flash,
    jsonify,
    redirect,
    render_template,
    request,
    url_for,
)
from flask_login import current_user, login_required
from itsdangerous import BadData, URLSafeSerializer
from sqlalchemy.exc import IntegrityError

from extensions import db
from models import Pet, Report, ReportPet, ReportStatusEvent
from report_sharing import AREA_LIMIT, DESCRIPTION_LIMIT, coordinates

reports_bp = Blueprint("reports", __name__, url_prefix="/reports")

# Real-world UTC offsets range from UTC+14 (Kiribati) to UTC-12 (Baker/
# Howland Islands), i.e. tz_offset_minutes (UTC - local) from -840 to
# +720. Anything outside that is forged/corrupted input, not a real
# timezone — reject it before it ever reaches timedelta(), which raises
# an uncaught OverflowError on an absurd value.
MIN_TZ_OFFSET_MINUTES = -14 * 60
MAX_TZ_OFFSET_MINUTES = 12 * 60


def _get_owned_report_or_404(report_id):
    """Every report lookup is scoped to current_user.id, same as pets."""
    report = Report.query.filter_by(id=report_id, owner_id=current_user.id).first()
    if report is None:
        abort(404)
    return report


def _validate_report_form(form):
    errors = {}

    last_seen_location = form.get("last_seen_location", "").strip()
    description = form.get("community_description", "").strip()
    last_seen_at_raw = form.get("last_seen_at", "").strip()
    tz_offset_raw = form.get("tz_offset_minutes", "").strip()
    notes = form.get("notes", "").strip()
    pet_ids_raw = form.getlist("pet_ids")

    if not last_seen_location:
        errors["last_seen_location"] = "Enter a general last-seen area."
    elif len(last_seen_location) > AREA_LIMIT:
        errors["last_seen_location"] = (
            f"Enter a general area of {AREA_LIMIT} characters or fewer."
        )

    latitude = longitude = None
    try:
        latitude, longitude = coordinates(form)
    except ValueError as error:
        errors["location"] = (
            "Choose where your pet was last seen."
            if not (form.get("latitude") and form.get("longitude"))
            else str(error)
        )
    if len(description) > DESCRIPTION_LIMIT:
        errors["community_description"] = (
            f"Keep the public description to {DESCRIPTION_LIMIT} characters or fewer."
        )

    # The <input type="datetime-local"> value is a naive wall-clock
    # timestamp in the browser's local timezone, with no offset attached.
    # A hidden field (set by JS via Date.getTimezoneOffset(), minutes to
    # ADD to local time to get UTC) lets us normalize it before comparing
    # against datetime.utcnow() or storing it — every other timestamp in
    # this app is UTC, and comparing a naive local value against UTC
    # directly accepts genuinely-future local times in timezones behind
    # UTC and rejects genuinely-past ones in timezones ahead of it.
    try:
        tz_offset_minutes = int(tz_offset_raw) if tz_offset_raw else 0
    except ValueError:
        tz_offset_minutes = 0

    last_seen_at = None
    if last_seen_at_raw:
        if not (MIN_TZ_OFFSET_MINUTES <= tz_offset_minutes <= MAX_TZ_OFFSET_MINUTES):
            errors["last_seen_at"] = "Enter a valid date and time."
        else:
            try:
                local_dt = datetime.strptime(last_seen_at_raw, "%Y-%m-%dT%H:%M")
                last_seen_at = local_dt + timedelta(minutes=tz_offset_minutes)
                if last_seen_at > datetime.utcnow():
                    errors["last_seen_at"] = "Last seen time cannot be in the future."
            except ValueError:
                errors["last_seen_at"] = "Enter a valid date and time."

    # Only ever accept pet ids that are both well-formed and actually owned
    # by the current user — a forged id for another user's pet is silently
    # dropped rather than trusted.
    try:
        requested_ids = {int(pid) for pid in pet_ids_raw}
    except ValueError:
        requested_ids = set()

    owned_pets = []
    if requested_ids:
        owned_pets = Pet.query.filter(
            Pet.id.in_(requested_ids), Pet.owner_id == current_user.id
        ).all()

    if not owned_pets:
        errors["pet_ids"] = "Select at least one pet."

    cleaned = {
        "last_seen_location": last_seen_location,
        "last_seen_at": last_seen_at,
        "community_area": last_seen_location,
        "community_description": description or None,
        "latitude": latitude,
        "longitude": longitude,
        "notes": notes or None,
        "pets": owned_pets,
    }
    return errors, cleaned


@reports_bp.route("", methods=["GET"])
@login_required
def list_reports():
    reports = (
        Report.query.filter_by(owner_id=current_user.id)
        .order_by(Report.created_at.desc())
        .all()
    )
    return render_template("reports/list.html", reports=reports)


def _publication_response(report):
    destination = url_for("reports.view_report", report_id=report.id)
    if request.accept_mimetypes.best == "application/json":
        return jsonify(destination=destination)
    return redirect(destination)


@reports_bp.route("/new", methods=["GET", "POST"])
@login_required
def new_report():
    pets = Pet.query.filter_by(owner_id=current_user.id).order_by(Pet.name.asc()).all()

    if not pets:
        flash("Add a pet before filing a missing pet report.", "info")
        return redirect(url_for("pets.new_pet", for_report=1))

    errors = {}
    signing = URLSafeSerializer(current_app.secret_key, salt="report-publication")
    values = {
        "last_seen_location": "",
        "last_seen_at": "",
        "notes": "",
        "community_description": "",
        "latitude": "",
        "longitude": "",
        "submission": signing.dumps([current_user.id, uuid4().hex]),
    }
    selected_pet_ids = set()

    if request.method == "GET":
        # "Report missing" on a pet page; only the user's own pets can match.
        requested_pet_id = request.args.get("pet_id", type=int)
        if requested_pet_id in {pet.id for pet in pets}:
            selected_pet_ids = {requested_pet_id}
        elif "pet_id" not in request.args and len(pets) == 1:
            selected_pet_ids = {pets[0].id}

    if request.method == "POST":
        errors, cleaned = _validate_report_form(request.form)
        for field in values.keys() - {"submission"}:
            values[field] = request.form.get(field, "")
        selected_pet_ids = {p.id for p in cleaned["pets"]}

        submission = request.form.get("submission", "")
        try:
            owner_id, public_token = signing.loads(submission)
        except BadData:
            owner_id, public_token = None, None
        if owner_id != current_user.id:
            errors["form"] = "This form expired. Review your details and publish again."
        else:
            values["submission"] = submission
            existing = Report.query.filter_by(
                owner_id=current_user.id, public_token=public_token
            ).first()
            if existing is not None:
                return _publication_response(existing)

        if not errors:
            selected_pets = cleaned.pop("pets")
            report = Report(
                owner_id=current_user.id,
                status="open",
                is_shared=True,
                shared_at=datetime.utcnow(),
                public_token=public_token,
                **cleaned,
            )
            report.report_pets = [ReportPet(pet=pet) for pet in selected_pets]
            report.status_events.append(
                ReportStatusEvent(from_status=None, to_status="open")
            )
            db.session.add(report)
            try:
                db.session.commit()
            except IntegrityError:
                db.session.rollback()
                existing = Report.query.filter_by(
                    owner_id=current_user.id, public_token=public_token
                ).first()
                if existing is None:
                    raise
                return _publication_response(existing)
            flash("Your missing pet report is published.", "success")
            return _publication_response(report)

        if request.accept_mimetypes.best == "application/json":
            return jsonify(errors=errors, submission=values["submission"]), 422

    return render_template(
        "reports/form.html",
        errors=errors,
        values=values,
        pets=pets,
        selected_pet_ids=selected_pet_ids,
        form_action=url_for("reports.new_report"),
    )


@reports_bp.route("/<int:report_id>", methods=["GET"])
@login_required
def view_report(report_id):
    report = _get_owned_report_or_404(report_id)
    return render_template(
        "reports/detail.html", report=report, statuses=Report.STATUSES
    )


@reports_bp.route("/<int:report_id>/status", methods=["POST"])
@login_required
def update_report_status(report_id):
    report = _get_owned_report_or_404(report_id)
    new_status = request.form.get("status", "").strip()

    if new_status not in Report.STATUSES:
        flash("Not a valid status.", "error")
        return redirect(url_for("reports.view_report", report_id=report.id))

    if new_status == report.status:
        flash(f"Status is already {new_status}.", "info")
        return redirect(url_for("reports.view_report", report_id=report.id))

    db.session.add(
        ReportStatusEvent(
            report_id=report.id, from_status=report.status, to_status=new_status
        )
    )
    report.status = new_status
    report.closed_at = datetime.utcnow() if new_status == "closed" else None
    db.session.commit()

    flash(f"Status changed to {new_status}.", "success")
    return redirect(url_for("reports.view_report", report_id=report.id))
