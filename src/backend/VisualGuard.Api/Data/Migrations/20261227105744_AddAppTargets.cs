using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VisualGuard.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddAppTargets : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AppId",
                table: "Projects",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "AppPath",
                table: "Projects",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "AppiumUrl",
                table: "Projects",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "DeviceId",
                table: "Projects",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Platform",
                table: "Projects",
                type: "TEXT",
                nullable: false,
                defaultValue: "web");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AppId",
                table: "Projects");

            migrationBuilder.DropColumn(
                name: "AppPath",
                table: "Projects");

            migrationBuilder.DropColumn(
                name: "AppiumUrl",
                table: "Projects");

            migrationBuilder.DropColumn(
                name: "DeviceId",
                table: "Projects");

            migrationBuilder.DropColumn(
                name: "Platform",
                table: "Projects");
        }
    }
}
